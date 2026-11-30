import csv,glob,os,json,random
random.seed(1)
AMB=set('airplane chirping_birds crackling_fire crickets engine helicopter insects rain sea_waves thunderstorm train vacuum_cleaner washing_machine wind clock_tick chainsaw'.split())
SFX=set('dog rooster pig cow cat hen sheep crow sneezing coughing door_wood_knock mouse_click door_wood_creaks can_opening glass_breaking car_horn church_bells clock_alarm fireworks toilet_flush water_drops laughing crying_baby'.split())
rows=[]
for r in csv.DictReader(open('/tmp/ds/ESC-50/meta/esc50.csv')):
    c=r['category'];lab='amb' if c in AMB else 'sfx' if c in SFX else None
    rows.append(dict(f='/tmp/ds/ESC-50/audio/'+r['filename'],y=lab,src='esc',cat=c,g='esc'+r['fold']+'_'+r['src_file']))
for f in sorted(glob.glob('/tmp/ds/gc/genres/*/*.wav')):
    g=f.split('/')[-2];rows.append(dict(f=f,y='mus',src='gtzan',cat=g,g='gz_'+os.path.basename(f)))
for f in sorted(glob.glob('/tmp/ds/gtzms/music_wav/*.wav')):rows.append(dict(f=f,y='mus',src='gtzms',cat='music',g='ms_'+os.path.basename(f)))
for f in sorted(glob.glob('/tmp/ds/gtzms/speech_wav/*.wav')):rows.append(dict(f=f,y='voi',src='gtzms',cat='speech',g='ms_'+os.path.basename(f)))
for f in sorted(glob.glob('/tmp/ds/sr/LibriSpeech/*/*/*/*.flac')):rows.append(dict(f=f,y='voi',src='libri',cat='speech',g='ls_'+f.split('/')[-3]))
for f in sorted(glob.glob('/tmp/ds/vox/orig/*.wav')):rows.append(dict(f=f,y='voi',src='vox',cat='speech',g='vx_'+os.path.basename(f)))
fs=sorted(glob.glob('/tmp/ds/fsdd/recordings/*.wav'));random.shuffle(fs)
for f in fs[:600]:rows.append(dict(f=f,y=None,src='fsdd',cat='word',g='fd_'+os.path.basename(f).split('_')[1]))
json.dump(rows,open('/tmp/ml/files.json','w'))
from collections import Counter;print(len(rows),Counter((r['src'],r['y']) for r in rows))
