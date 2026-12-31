from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 t=b.new_page()
 t.on('pageerror',lambda e: print(e))
 t.goto('http://localhost:8090')
 t.select_option("#model","custom")
 t.set_input_files('#file','demo.mp4')
 t.wait_for_timeout(2500)
 print(t.inner_text('body'))
 t.screenshot(path="dashboard.png",full_page=True)
 with t.expect_download() as download:
  t.click('#save')
 rows=open(download.value.path()).readlines()
 assert len(rows)>10 and len(set(r.split(',')[1] for r in rows))<len(rows)-1
 t.wait_for_timeout(3000)
 print(t.inner_text('#status'))
