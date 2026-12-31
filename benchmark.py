import sys
import cv2
import numpy as np
from app import detector

video = cv2.VideoCapture(sys.argv[1])
frames = []
for _ in range(50):
    ok, image = video.read()
    if not ok:
        break
    frames.append(image)
if not frames:
    raise SystemExit('No readable frames')
for size in (416, 640):
    detector.predict(frames[0], size, .35)
    results = [detector.predict(f, size, .35) for f in frames]
    times = [r['ms'] for r in results]
    print(size, len(times), 'frames, median / p95 ms', np.percentile(times, [50,95]),
          'total detections', sum(len(r['objects']) for r in results))
