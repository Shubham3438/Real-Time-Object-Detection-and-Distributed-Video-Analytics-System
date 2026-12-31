"""Run in a separate training environment with COCO128 extracted."""
import sys, random, hashlib, shutil
from pathlib import Path
import cv2, yaml
from ultralytics import YOLO

root = Path(sys.argv[1]).resolve()
model = YOLO(sys.argv[2])
images = sorted((root/'images/train2017').glob('*.jpg'))
random.Random(42).shuffle(images)
assert len(images)==128
seen=set()
work=Path('experiment').resolve()
work.mkdir(exist_ok=False)
count=0
for i,image in enumerate(images):
    pixels=cv2.imread(str(image))
    assert pixels is not None
    digest=hashlib.sha256(pixels.tobytes()).digest()
    assert digest not in seen
    seen.add(digest)
    split='val' if i<24 else 'train'
    for kind in ['images','labels']:
        (work/kind/split).mkdir(parents=True,exist_ok=True)
    shutil.copy(image,work/'images'/split)
    src=root/'labels/train2017'/(image.stem+'.txt')
    lines=src.read_text().splitlines() if src.exists() else []
    cleaned=[]
    for line in dict.fromkeys(lines):
        if not line.strip(): continue
        cls,x,y,w,h=map(float,line.split())
        assert cls in model.names and 0<w<=1 and 0<h<=1
        assert x-w/2>=-1e-4 and y-h/2>=-1e-4 and x+w/2<=1.0001 and y+h/2<=1.0001
        cleaned.append(f'{int(cls)} {x} {y} {w} {h}')
        count+=1
        if i<4:
            H,W=pixels.shape[:2]
            a,b=int((x-w/2)*W),int((y-h/2)*H)
            cv2.rectangle(pixels,(a,b),(int((x+w/2)*W),int((y+h/2)*H)),(30,240,100),2)
            cv2.putText(pixels,model.names[int(cls)],(a,max(14,b)),0,.48,(30,240,100),1)
    if i<4: cv2.imwrite(str(work/f'review{i}.jpg'),pixels)
    (work/'labels'/split/src.name).write_text('\n'.join(cleaned))
print(count,'annotations')
data=work/'dataset.yaml'
data.write_text(yaml.safe_dump(dict(path=str(work),train='images/train',val='images/val',names=model.names)))
model.train(data=str(data),epochs=2,batch=8,imgsz=320,device='cpu',workers=0,freeze=10,
            project=str(work),name='fit',plots=False,amp=False,optimizer='AdamW',lr0=.0001,seed=42)
best=YOLO(str(work/'fit/weights/best.pt'))
shutil.copy(best.export(format='onnx',dynamic=True,imgsz=416,simplify=False,opset=17),'custom.onnx')
