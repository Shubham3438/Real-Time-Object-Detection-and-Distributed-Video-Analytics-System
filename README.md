# Flow | Real-time object detection and video analytics

## Phone scanner

See [MOBILE.md](MOBILE.md) for Windows setup, QR pairing, privacy, USB and troubleshooting. Start the Docker stack, open the laptop dashboard and choose **Connect phone → Create QR** to opt into a temporary Cloudflare HTTPS relay. Camera access starts on the paired device only after it grants permission.

![Browser dashboard with Kafka class totals](dashboard.png)

Flow analyzes local video or a webcam. Use it to compare two YOLO11n models and see how sampling, resolution and caching affect latency. Built with OpenAI Codex assistance for local experimentation.

## Start all four containers

Install Docker with Compose v2. From the extracted Flow directory run

    docker compose up --build -d
    docker compose ps

Open http://localhost:8090 when the services are ready. Choose **Open video** and select the included demo.mp4. Compare Original and Fine-tuned using identical resolution and confidence. Scroll down for the React summary. Export before switching videos. Finish with `docker compose down`.

    Browser → NestJS gateway → Python Flask + ONNX Runtime
                    ↓
              Apache Kafka → NestJS analytics → /stats → React

The gateway keeps the 128 most recent exact JPEG and query matches in an LRU cache. A cache hit reports zero model time. The browser compares 64×36 thumbnails against the last submitted frame. Fewer than five pixels changing by more than 12 channel levels suppresses inference for up to 400 ms. Disable this for small or slow objects. Skips count browser sampling attempts, including repeated decoded frames. The last analyzed view stays visible between submissions.

Kafka carries labels and cache status only. Each gateway request waits for a broker acknowledgement. Totals include cache hits and repeated detections across sessions, reset on consumer restart and may include replays. This single-broker demo has no failover. The React panel polls once per second. Video controls and tracking use browser JavaScript. The standalone Python option below excludes Kafka, caching and React.

## Verification

With the stack running, use Python 3.12 and run `python integration.py` to test both models, invalid input, cache reuse and delivery to /stats. Optional `python browser_test.py` uses Playwright and Linux Chromium at /usr/bin/chromium, opens the fine-tuned demo, exports CSV and refreshes dashboard.png.

## Training and annotation review

Use a fresh Linux Python 3.12 virtual environment separate from inference. Training requires the CPU PyTorch wheels. Download [COCO128](https://github.com/ultralytics/assets/releases/download/v0.0.0/coco128.zip) and extract into this directory. Download [initial weights](https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt).

    python -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r training-lock.txt
    OMP_NUM_THREADS=3 MKL_NUM_THREADS=3 python train.py coco128 yolo11n.pt

The script requires a fresh experiment directory, checks for corrupt and duplicate images, validates normalized YOLO boxes, removes repeated annotation rows, renders four samples and writes a seeded 104/24 split. Labels come from COCO. Review annotations in results/annotations.jpg. To correct a source label, edit its corresponding text row in labels/train2017 using class ID, center X, center Y, width and height normalized to the image. Keep validation separate. Training replaces custom.onnx. Rebuild containers afterward.

The two-epoch CPU run froze ten layers and used 929 annotations. Epoch two reached 0.4982 mAP50 and 0.3374 mAP50–95 at 320 pixels. See results/results.csv and results/best.pt. These 24 validation images may overlap pretraining. There is no evidence of improvement over the original or generalization to new footage. False detections and track switches occur. Check COCO image rights, OpenCV sample rights and Ultralytics license terms before publication.

## Standalone inference
Run from this directory with Python 3.12 on Linux or macOS.

    python3 -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python app.py

On Windows activate with .venv\Scripts\activate. Visit http://localhost:5000 and open an MP4 or use your camera. Stop releases the camera. Export before starting another session. CSV coordinates are normalized to frame width and height.

Docker alternative

    docker build -t flow .
    docker run --rm -p 127.0.0.1:5000:5000 flow

## Design
The browser samples the latest frame after each response, skipping intermediate frames under load. POST /detect?size=416&threshold=0.35 accepts a raw JPEG up to 4 MB. Python letterboxes the frame, runs YOLO11n on CPU with two ONNX Runtime threads, applies per-class nonmaximum suppression and returns boxes, labels, confidence and model latency. The browser matches same-class centroids greedily, retaining tracks through two missed frames. IDs may switch during crossings or rapid motion. Track counts cannot establish unique visitors.

Keep the dashboard and standalone Flask server local. They lack authentication. Only the separate scanner listener requires a paired session for detection. This is a demo, not a production service. Frames go to the Flask server without persistent storage. Webcam access requires localhost or HTTPS.

## Reproduce the benchmark
Download the [OpenCV sample](https://github.com/opencv/opencv/blob/master/samples/data/vtest.avi) as vtest.avi. With FFmpeg installed run

    ffmpeg -i vtest.avi -t 5 -pix_fmt yuv420p sample.mp4
    python benchmark.py sample.mp4

See benchmark.txt for the measured model-only times after one warmup at each size on the first 50 frames. Counts include repeated objects. Accuracy has not been measured. Browser FPS includes encoding, network and rendering.

## Model and scope
Includes [Ultralytics YOLO11n ONNX](https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.onnx) pretrained on COCO. Review [Ultralytics licensing](https://www.ultralytics.com/license) before redistribution or commercial use. Demo screenshot uses the OpenCV sample above. This prototype covers inference and tracking.
