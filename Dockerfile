FROM python:3.12-slim
ENV OPENCV_IO_MAX_IMAGE_PIXELS=5000000
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=secret,id=ca,target=/run/ca.pem if [ -f /run/ca.pem ]; then export PIP_CERT=/run/ca.pem; fi; pip install --no-cache-dir -r requirements.txt
COPY app.py index.html *.onnx ./
CMD ["flask","--app","app","run","--host=0.0.0.0"]
