import ast
import time
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from flask import Flask, request

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 4_000_000


class Detector:
    def __init__(self, name='model.onnx'):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.net = ort.InferenceSession(str(Path(__file__).with_name(name)), options,
                                        providers=['CPUExecutionProvider'])
        self.names = ast.literal_eval(self.net.get_modelmeta().custom_metadata_map['names'])

    def predict(self, image, size, threshold):
        h, w = image.shape[:2]
        scale = size / max(h, w)
        width, height = max(1, round(w*scale)), max(1, round(h*scale))
        x, y = (size-width)//2, (size-height)//2
        padded = np.full((size, size, 3), 114, np.uint8)
        padded[y:y+height, x:x+width] = cv2.resize(image, (width, height))
        blob = cv2.dnn.blobFromImage(padded, 1/255, swapRB=True)
        start = time.perf_counter()
        rows = self.net.run(None, {self.net.get_inputs()[0].name: blob})[0][0].T
        ms = round(1000*(time.perf_counter()-start), 1)
        scores = rows[:, 4:].max(axis=1)
        rows = rows[scores > threshold]
        scores = scores[scores > threshold]
        boxes = rows[:, :4].copy()
        boxes[:, :2] -= boxes[:, 2:]/2
        classes = rows[:, 4:].argmax(axis=1)
        results = []
        for label in np.unique(classes):
            ids = np.where(classes == label)[0]
            keep = cv2.dnn.NMSBoxes(boxes[ids].tolist(), scores[ids].tolist(), threshold, .45)
            for i in ids[list(keep)]:
                a, b, c, d = boxes[i]
                corners = [(a-x)/width, (b-y)/height, (a+c-x)/width, (b+d-y)/height]
                results.append(dict(label=self.names[int(label)], score=float(scores[i]),
                                    box=np.clip(corners, 0, 1).tolist()))
        return dict(objects=results, ms=ms)


detector = Detector()
custom = Detector('custom.onnx') if Path(__file__).with_name('custom.onnx').exists() else None


@app.get('/')
def home():
    return Path(__file__).with_name('index.html').read_text()


@app.post('/detect')
def detect():
    size = request.args.get('size', 416, type=int)
    threshold = request.args.get('threshold', .35, type=float)
    raw = request.get_data()
    if not raw or size not in (416, 640) or not .1 <= threshold <= .95:
        return 'Invalid frame or settings', 400
    frame = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        return 'Cannot decode frame', 400
    # select trained model explicitly
    selected = custom if request.args.get('model') == 'custom' else detector
    if selected is None:
        return 'Weights unavailable', 503
    return selected.predict(frame, size, threshold)


if __name__ == '__main__':
    app.run()
