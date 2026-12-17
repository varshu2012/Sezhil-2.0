"""Train away from the Pi. Run from the scratch folder after fetch.py and field.py."""
import os
os.environ.update(TF_CPP_MIN_LOG_LEVEL='2',TF_NUM_INTRAOP_THREADS='4',TF_NUM_INTEROP_THREADS='1')
from pathlib import Path
import numpy as np, tensorflow as tf, json, flatbuffers
from PIL import Image
from tensorflow.lite.python import schema_py_generated as schema
tf.keras.utils.set_random_seed(124)
K=tf.keras
base=K.applications.MobileNetV2(weights='imagenet',include_top=True,input_shape=(224,224,3))
small=K.applications.MobileNetV2(weights=None,include_top=False,input_shape=(160,160,3))
small.set_weights(base.get_weights()[:-2])
features=K.Model(small.input,K.layers.Concatenate()([
    K.layers.GlobalAveragePooling2D()(small.get_layer(n).output)
    for n in ('block_6_expand_relu','block_13_expand_relu','out_relu')]))
features.trainable=False
def load(paths):
    return (np.array([np.asarray(Image.open(p)) for p in paths],dtype=np.uint8),
            np.array([int(p.parent.name) for p in paths]))
train=[];test=[]
for i in range(11):
    paths=sorted(Path('data',str(i)).glob('*.jpg'))
    assert len(paths)>=50,(i,len(paths))
    cutoff=len(paths)//6
    test+=paths[:cutoff]
    train+=paths[cutoff:]+sorted(Path('train',str(i)).glob('*.jpg'))
field=sorted(Path('test').glob('*/*.jpg'))
print(len(train),len(test),len(field),flush=True)
def extract(images):
    result=[]
    for i in range(0,len(images),32):
        x=images[i:i+32].astype('float32')/127.5-1
        result.append(features(x,training=False).numpy())
        if i%640==0: print(i,flush=True)
    return np.concatenate(result)
x,y=load(train)
a=extract(x)
b=extract(x[:,:,::-1])
del x
X=np.concatenate([a,b])
Y=np.tile(y,2)
head=K.Sequential([K.Input((X.shape[1],)),K.layers.BatchNormalization(),
    K.layers.Dropout(.35),K.layers.Dense(128,activation='relu'),
    K.layers.Dropout(.3),K.layers.Dense(11,activation='softmax')])
head.compile(optimizer=K.optimizers.Adam(.001),loss='sparse_categorical_crossentropy',metrics=['accuracy'])
head.fit(X,Y,batch_size=64,epochs=18,verbose=2)
model=K.Model(features.input,head(features.output,training=False))
converter=tf.lite.TFLiteConverter.from_keras_model(model)
converter.optimizations=[tf.lite.Optimize.DEFAULT]
raw=converter.convert()
# Minimum MediaPipe metadata schema. The app maps output indices to labels.
def annotate(raw):
    b=flatbuffers.Builder(1024)
    def table(size,refs,types={}):
        b.StartObject(size)
        for i,x in refs.items():b.PrependUOffsetTRelativeSlot(i,x,0)
        for i,x in types.items():b.PrependUint8Slot(i,x,0)
        return b.EndObject()
    def vec(o):
        b.StartVector(4,1,4);b.PrependUOffsetTRelative(o);return b.EndVector()
    value=b.CreateNumpyVector(np.array([127.5],dtype='float32'))
    norm=table(2,{0:value,1:value})
    proc=table(2,{1:norm},{0:1})
    image=table(2,{},{0:1})
    content=table(3,{1:image},{0:2})
    inp=table(7,{0:b.CreateString('image'),3:content,4:vec(proc)})
    out=table(7,{0:b.CreateString('probabilities'),3:table(3,{1:table(0,{})},{0:1})})
    sub=table(10,{2:vec(inp),3:vec(out)})
    meta=table(8,{0:b.CreateString('Sezhil leaf classifier'),3:vec(sub)})
    b.Finish(meta,b'M001')
    t=schema.ModelT.InitFromObj(schema.Model.GetRootAsModel(raw,0))
    buf=schema.BufferT();buf.data=np.frombuffer(b.Output(),dtype=np.uint8)
    md=schema.MetadataT();md.name='TFLITE_METADATA';md.buffer=len(t.buffers)
    t.buffers.append(buf);t.metadata=list(t.metadata or [])+[md]
    b=flatbuffers.Builder(1024)
    b.Finish(t.Pack(b),b'TFL3')
    return bytes(b.Output())
raw=annotate(raw)
Path('leaf.tflite').write_bytes(raw)
inter=tf.lite.Interpreter(model_content=raw,num_threads=3)
inter.allocate_tensors()
def evaluate(paths):
    x,y=load(paths)
    probs=[]
    for img in x:
        inter.set_tensor(inter.get_input_details()[0]['index'],img[None].astype('float32')/127.5-1)
        inter.invoke()
        probs.append(inter.get_tensor(inter.get_output_details()[0]['index'])[0])
    pred=np.argmax(probs,axis=1)
    keep=(np.max(probs,axis=1)>=.9)&(pred!=10)
    cm=tf.math.confusion_matrix(y,pred,num_classes=11).numpy()
    return dict(n=len(paths),accuracy=float((pred==y).mean()),matrix=cm.tolist(),
        selected=int(keep.sum()),selectedCorrect=int((pred[keep]==y[keep]).sum()),
        nonTomatoAccepted=int(((y==10)&keep).sum()))
report=dict(train=len(train),bytes=len(raw),plantVillage=evaluate(test),plantDoc=evaluate(field) if field else None)
print(report)
Path('metrics.json').write_text(json.dumps(report,indent=2))
