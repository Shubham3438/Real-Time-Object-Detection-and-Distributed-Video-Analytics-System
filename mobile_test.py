"""Optional local integration test. Use the fixed HTTPS test origin described in MOBILE.md."""
import base64
import http.client
import http.server
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import tempfile
import threading
from playwright.sync_api import sync_playwright

HOST = 'http://localhost:8090'
ORIGIN = 'https://127.0.0.1:9443'


class LocalProxy(http.server.BaseHTTPRequestHandler):
    """Local TLS termination only, never creates a tunnel."""
    def do_GET(self):
        conn = http.client.HTTPConnection('127.0.0.1', 8091, timeout=15)
        data = self.rfile.read(int(self.headers.get('content-length', '0')))
        conn.request(self.command, self.path, data, dict(self.headers))
        result = conn.getresponse()
        self.send_response(result.status)
        for name, value in result.getheaders():
            if name.lower() not in ['connection', 'transfer-encoding', 'keep-alive']:
                self.send_header(name, value)
        self.end_headers()
        try:
            self.wfile.write(result.read())
        except (BrokenPipeError,ConnectionResetError):
            pass  # Stop and camera switch cancel the pending frame.
        finally:
            conn.close()

    do_POST = do_GET

    def log_message(self, *args):
        pass


def run(browser, folder):
    admin = browser.new_page(viewport={'width': 1340, 'height': 920})
    errors = []
    admin.on('pageerror', lambda e: errors.append(str(e)))
    admin.goto(HOST)
    admin.wait_for_selector('#phones button')
    info = admin.request.get(HOST + '/phone/status', headers={'X-Flow-Host': '1'}).json()
    assert info['privateProxy'] and not info['paired'], 'Use an isolated stack with FLOW_SCANNER_ORIGIN set'
    assert admin.request.post(HOST + '/phone/start').status == 403
    admin.click('#phones button')
    admin.get_by_text('Create QR',exact=True).click()
    admin.wait_for_selector('dialog img')
    invite = admin.request.get(HOST+'/phone/status',headers={'X-Flow-Host':'1'}).json()
    url = invite['link']
    assert url.startswith(ORIGIN + '/#join=')
    (folder/'qr.png').write_bytes(base64.b64decode(invite['qr'].split(',')[1]))
    admin.screenshot(path=str(folder/'host.png'))
    context = browser.new_context(is_mobile=True, has_touch=True, viewport={'width':390, 'height':844},
                                  permissions=['camera'], ignore_https_errors=True)
    page = context.new_page()
    page.set_default_timeout(8000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print(m.text) if m.type=='error' else None)
    client = context.request
    assert client.post(ORIGIN+'/detect',headers={'Origin':ORIGIN}).status == 401
    assert client.post(ORIGIN+'/pair',headers={'Origin':'https://invalid.example'}).status == 403
    # Decode the rendered QR when the optional computer vision dependency is installed.
    try:
        import cv2
    except ImportError:
        pass
    else:
        qr=cv2.imread(str(folder/'qr.png'))
        assert cv2.QRCodeDetector().detectAndDecode(qr)[0]==url
    page.add_init_script('''if (navigator.mediaDevices) {
        const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = options => {
            window.requestedLens = options.video.facingMode?.ideal;
            return capture(options);
        };
    }''')
    page.goto(url)
    page.wait_for_selector('#paired.on')
    assert '#join' not in page.url
    assert client.get(ORIGIN+'/phone/status').status == 404
    assert client.get(ORIGIN+'/stats').status == 404
    assert client.post(ORIGIN+'/pair',headers={'Origin':ORIGIN,'X-Flow-Invite':url.split('=')[1]}).status == 403
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    page.screenshot(path=str(folder/'idle.png'),full_page=True)
    page.click('#toggle')
    page.locator('#fps').filter(has_text='fps').wait_for()
    assert page.evaluate("document.querySelector('video').srcObject.getAudioTracks().length===0")
    assert page.evaluate("window.requestedLens")=="environment"
    page.screenshot(path=str(folder/'camera.png'),full_page=True)
    with page.expect_download() as d:
        page.click('#snapshot')
    assert Path(d.value.path()).stat().st_size>5000
    page.click('#flip')
    page.locator('#fps').filter(has_text='fps').wait_for()
    assert page.input_value('#lens')=='user' and page.evaluate('window.requestedLens')=='user'
    page.click('#toggle')
    assert page.evaluate("!document.querySelector('video').srcObject")
    page.set_input_files('#pick','demo.jpg')
    page.locator('#results div').first.wait_for()
    page.screenshot(path=str(folder/'photo.png'),full_page=True)
    page.click('summary')
    page.select_option('#model','custom')
    page.wait_for_selector('#snapshot:enabled')
    page.set_input_files('#pick','demo.mp4')
    page.wait_for_selector('#snapshot:enabled')
    page.set_viewport_size({'width':844,'height':390})
    page.wait_for_timeout(400)
    assert page.evaluate('document.body.scrollWidth <= innerWidth')
    page.screenshot(path=str(folder/'wide.png'))
    admin.get_by_text('Stop sharing',exact=True).click()
    admin.get_by_text('Create QR',exact=True).wait_for()
    assert client.get(ORIGIN+'/session').status == 403
    assert not errors,errors
    print('PASS pairing, access control, replay, camera, flip, stop, saved frame, still photo, video, model selection, revoke')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        folder = Path(os.getenv('FLOW_TEST_OUTPUT',tmp))
        cert, key = Path(tmp)/'cert.pem', Path(tmp)/'key.pem'
        subprocess.run(['openssl','req','-new','-newkey','rsa:2048','-nodes','-x509','-days','1','-subj','/CN=localhost',
                        '-keyout',str(key),'-out',str(cert)],check=True,stderr=subprocess.DEVNULL)
        server = http.server.ThreadingHTTPServer(('127.0.0.1',9443),LocalProxy)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(cert,key)
        server.socket=ctx.wrap_socket(server.socket,server_side=True)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        clip = str(Path(tmp)/'webcam.y4m')
        subprocess.run(['ffmpeg','-v','error','-i','demo.mp4','-vf','fps=15,scale=640:480','-pix_fmt','yuv420p',clip],check=True)
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),
           args=['--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+clip])
        try:
            run(browser,folder)
        finally:
            browser.close()
            server.shutdown()
