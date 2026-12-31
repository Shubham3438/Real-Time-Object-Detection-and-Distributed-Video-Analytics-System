# Flow on your phone

The laptop runs the models. Your mobile browser shows the camera and overlays detections. No IP address, WSL command, phone app, domain or Cloudflare account is needed for the normal setup. An internet connection is required on both devices. You can use different networks.

## Start on Windows

1. Open Docker Desktop. If the previous version is running, open its folder in VS Code and run `docker compose down` in that folder. This frees port 8090. Leave your other Docker projects alone.
2. Extract **Flow-Mobile.zip** into an empty folder. Open the folder where you see **compose.yaml** and **Start-Flow.cmd**.
3. Double-click **Start-Flow.cmd**, or in VS Code choose **Terminal → New Terminal** and run the command below. VS Code users can also press Ctrl+Shift+B to run the included Docker task. The first build needs internet and can take several minutes.

       docker compose up --build -d --wait

4. Open http://localhost:8090 on the laptop. Keep the laptop awake, connected and plugged in. Keep Docker running. After startup, VS Code can be closed.
5. Click **Connect phone → Create QR**. This explicitly starts a temporary Cloudflare Quick Tunnel by default. Wait for the QR. If you have an existing private proxy, see below.
6. Use the phone's built-in camera to scan the QR. Open the link in **Chrome on Android** or **Safari on iPhone**. Use **Copy link** for a tablet or another browser with a camera. Keep the entire link including the part after # private. It grants access to the first device that opens it.
7. Wait for **Paired**, then tap **Start camera → Allow**. Flow requests the rear camera first. The rotate button switches to front or rear. In **Scan settings → Camera** you can select a specific camera exposed by your browser after granting permission.
8. On the laptop the Kafka summary counts detections across all sessions, including repeated objects. Live images and labels appear on the scanning device. The laptop UI does not mirror the phone's live preview.

## In the field

- The picture icon opens a photo or video. Use **Save image** for a JPEG of the last analyzed frame with boxes. The preview can move ahead of the labels on a slow connection. Hold still briefly before saving.
- **Data saver** reduces the long edge to 512 pixels and sends at most two frames per second. Normal mode sends up to eight per second. The phone uses upload data. **Inference** is model time, **Round trip** includes encoding, network and processing. Lower confidence to show more results, at the cost of more false positives.
- On a phone, switching tabs stops a live camera. Tap **Start camera** again to resume. Tap **Stop** to release it while staying paired.
- A QR expires after five minutes or one use. For another device click **Mobile access → Pair another**. Up to eight sessions are allowed, subject to host capacity. Each lasts at most eight hours. **Replace QR** cancels the pending invitation only.
- **Disconnect device** ends one session. **Mobile access → Stop sharing** on the laptop revokes every session, including pending invitations. Close the modal only if you intend to keep sharing. Shut the whole stack down with `docker compose down`.

## Privacy and connectivity

A Quick Tunnel exposes a temporary HTTPS address for the scanner only. The address can be reached on the public internet. An unpaired visitor cannot request detections or access the laptop dashboard. Cloudflare terminates HTTPS and relays frame data to the laptop. It can see the requests. Only scan permitted subjects and avoid private footage. The app requests no microphone, does not save uploaded frames to disk and publishes label names and cache flags to Kafka. The laptop dashboard and proxy origin are bound to loopback. Do not forward ports 8090 or 8091 to the public internet.

Quick Tunnels are a best-effort demo service. Campus or corporate wireless may block outbound tunnel traffic, including port 7844. Try an allowed network or your own hotspot. No ports need to be opened in Windows Firewall. If the phone browser opens inside a QR reader, use a fresh link directly in Safari or Chrome. If a QR expired, request a new one. If no mobile control appears, check that the new project is running and hard-refresh the laptop page. If startup fails, inspect `docker compose ps -a` and `docker compose logs --tail 60 dashboard analytics`.

## Local options without Cloudflare

**External webcam on the laptop.** Open http://localhost:8090/scan directly. Click **Start camera** and choose an available camera from **Scan settings**.

**Personal Android phone over USB.** No relay is needed. Only do this with your own trusted phone and computer. Enable USB debugging in Android Developer options and connect a data cable. Accept the debugging prompt for your laptop. In desktop Chrome open `chrome://inspect/#devices`, enable **Discover USB devices** and open **Port forwarding**. Forward device port **8090** to **localhost:8090**, and enable forwarding. On the phone open **http://localhost:8090/scan** in Chrome. This gives the phone local dashboard access as well. Remove forwarding and disable USB debugging when done. See [Chrome's guide](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/).

**Private HTTPS reverse proxy.** For an existing trusted TLS service such as Tailscale Serve, route its root to http://127.0.0.1:8091. Set `FLOW_SCANNER_ORIGIN=https://your-real-https-host` in a .env file beside compose.yaml, without a trailing slash. Restart with `docker compose up -d --wait`. The QR now uses your private URL. Devices must be able to reach the proxy. Stop sharing revokes sessions in Flow. Manage the external proxy separately.

## Optional developer tests

- Run `python integration.py` against the stack to verify both models, cache and event processing. To test pairing logic independently, run `npm ci` and `node --test mobile.test.js` in services with Node 22.
- For a local TLS test on Linux, use a separate test instance with ports 8090, 8091 and 9443 free. Install Python Playwright, Chromium, FFmpeg and OpenSSL. Run `FLOW_SCANNER_ORIGIN=https://127.0.0.1:9443 docker compose up --build -d --wait`, then `python mobile_test.py`. The test uses a temporary local test certificate and Chromium's simulated camera. No public link is created. Destroy the test stack with `docker compose down` before launching normally.
