from flask import Flask,abort,jsonify,request,send_file
from flask_socketio import SocketIO
from werkzeug.security import generate_password_hash,check_password_hash
from pathlib import Path
from contextlib import contextmanager
from collections import deque
import os,sqlite3,json,hashlib,unicodedata,re,secrets,time,threading
import quickjs
ROOT=Path(__file__).resolve().parent
DB=Path(os.environ.get('DUSK_DB',ROOT/'instance'/'duel.sqlite3'))
CLIENT=os.getenv('GOOGLE_CLIENT_ID','').strip()
app=Flask(__name__,static_folder=None)
socketio=SocketIO(app,cors_allowed_origins=os.getenv('DUSK_WS_ORIGINS','*'))
app.config['MAX_CONTENT_LENGTH']=32000
TTL=30*86400
COST={'s':(80,0),'w':(80,0),'a':(100,0),'b':(0,100),'f':(0,150),'p':(160,150),'h':(120,100),'u':(200,200)}
def empty():
    return dict(gold=0,wins=0,total=0,points=0,unlocked=[],items={},ach=[],best=0,avatar=None,equip={})
def migrate(raw):
    d=json.loads(raw)
    if 'total' in d:return d
    s={**empty(),**d}
    s['points']=s['total']=sum(s.pop('xp',{}).values())
    items={}
    for key in s['items']:
        if key[:1] in COST:
            if key[0] in items:s['gold']+=dict(s=80,w=80,h=120,p=160,b=200,f=140)[key[0]]
            items[key[0]]=1
    s['items']=items
    return s
def digest(s):return hashlib.sha256(s.encode()).hexdigest()
@contextmanager
def db():
    c=sqlite3.connect(DB,timeout=8)
    c.row_factory=sqlite3.Row
    try:
        with c:
            c.execute('BEGIN IMMEDIATE')
            yield c
    finally:c.close()
DB.parent.mkdir(parents=True,exist_ok=True)
with db() as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY,name TEXT NOT NULL,handle TEXT UNIQUE NOT NULL,sub TEXT UNIQUE,state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,player TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS wins(player TEXT,event TEXT,at INTEGER,PRIMARY KEY(player,event));
    CREATE TABLE IF NOT EXISTS credentials(player TEXT PRIMARY KEY,password TEXT,recovery TEXT);
    CREATE TABLE IF NOT EXISTS friendship (
        sender TEXT NOT NULL, recipient TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(sender,recipient)
    );
    CREATE INDEX IF NOT EXISTS friendship_recipient ON friendship(recipient);
    CREATE TABLE IF NOT EXISTS challenge (
        sender TEXT NOT NULL, recipient TEXT NOT NULL, expires REAL NOT NULL,
        room TEXT, PRIMARY KEY(sender,recipient)
    );
    CREATE INDEX IF NOT EXISTS challenge_recipient ON challenge(recipient);
    CREATE INDEX IF NOT EXISTS wins_clock ON wins(player,at);
    """)
def current(c):
    row=c.execute('SELECT * FROM players WHERE id=(SELECT player FROM sessions WHERE hash=? AND expires>?)',(digest(request.cookies.get('duel','')),time.time())).fetchone()
    return row
def state(c,uid,s):
    c.execute('UPDATE players SET state=? WHERE id=?',(json.dumps(s,ensure_ascii=False),uid))
def create(c,name):
    uid=secrets.token_hex(10)
    try:c.execute('INSERT INTO players VALUES(?,?,?,NULL,?)',(uid,name,name.casefold(),json.dumps(empty())))
    except sqlite3.IntegrityError:abort(409)
    return uid
def profile(c,uid,rotate=False,code=None):
    row=c.execute('SELECT * FROM players WHERE id=?',(uid,)).fetchone()
    res=jsonify(id=uid,name=row['name'],google=bool(row['sub']),client=CLIENT,state=migrate(row['state']),password=bool(c.execute('SELECT 1 FROM credentials WHERE player=?',(uid,)).fetchone()),recovery=code)
    if rotate:
        token=secrets.token_urlsafe(32)
        c.execute('DELETE FROM sessions WHERE hash=? OR expires<=?',(digest(request.cookies.get('duel','')),time.time()))
        c.execute('INSERT INTO sessions VALUES(?,?,?)',(digest(token),uid,int(time.time())+TTL))
        res.set_cookie('duel',token,max_age=TTL,httponly=True,secure=request.is_secure or os.getenv('DUSK_HTTPS')=='1',samesite='Lax')
    return res
def string(k):
    v=request.json.get(k,'')
    if not isinstance(v,str):abort(400)
    return v
def namefield():
    n=unicodedata.normalize('NFKC',string('name').strip())
    if not re.fullmatch(r'\w{2,22}',n) or 'ـ' in n or not any(ch.isalpha() for ch in n):abort(400)
    return n
def password(c,uid):
    pw=string('password')
    if not 8<=len(pw)<=128 or pw!=string('confirm'):abort(400)
    code=secrets.token_urlsafe(18)
    c.execute('INSERT OR REPLACE INTO credentials VALUES(?,?,?)',(uid,generate_password_hash(pw,method='scrypt'),digest(code)))
    c.execute('DELETE FROM sessions WHERE player=?',(uid,))
    return profile(c,uid,True,code)
attempts={}
@app.before_request
def before():
    if request.method!='POST':return
    if not request.is_json or request.headers.get('Sec-Fetch-Site') not in (None,'same-origin'):abort(403)
    if request.origin and request.origin.split('://')[-1]!=request.host:abort(403)
    if not isinstance(request.json,dict):abort(400)
    if request.path.split('/')[-1] in ('register','login','reset','google','password'):
        now=time.monotonic()
        key=(request.remote_addr,request.path)
        if len(attempts)>5000:attempts.clear()
        q=attempts.setdefault(key,deque())
        while q and now-q[0]>60:q.popleft()
        if len(q)>=15:abort(429)
        q.append(now)
@app.after_request
def after(r):
    r.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Cross-Origin-Opener-Policy':'same-origin-allow-popups'})
    return r
@app.get('/')
@app.get('/duel.html')
def game():return send_file(ROOT/'duel.html')
@app.post('/api/google')
def google():
    if not CLIENT:abort(503)
    from google.auth.transport.requests import Request
    from google.oauth2.id_token import verify_oauth2_token
    try:
        v=verify_oauth2_token(string('credential'),Request(),CLIENT)
        if v['aud']!=CLIENT or not v['sub']:abort(401)
    except Exception:abort(401)
    with db() as c:
        row=current(c)
        owner=c.execute('SELECT id FROM players WHERE sub=?',(v['sub'],)).fetchone()
        if request.json.get('link'):
            if not row or row['id']!=request.json.get('id'):abort(401)
            if owner or row['sub']:abort(409)
            uid=row['id']
        elif owner:return profile(c,owner[0],True)
        else:uid=create(c,'مقاتل_'+secrets.token_hex(5))
        c.execute('UPDATE players SET sub=? WHERE id=?',(v['sub'],uid))
        return profile(c,uid,True)
def award(c,uid,event,mode,stage=0):
    if not uid:return
    if not c.execute('INSERT OR IGNORE INTO wins VALUES(?,?,?)',(uid,event,int(time.time()))).rowcount:return
    s=migrate(c.execute('SELECT state FROM players WHERE id=?',(uid,)).fetchone()[0])
    s['gold']+={4:65,6:120}.get(mode,40)
    s['wins']+=1;s['total']+=50;s['points']+=50
    def badge(b):
        if b not in s['ach']:s['ach'].append(b)
    badge('أول فوز')
    if s['wins']>=10:badge('عشرة انتصارات')
    if mode==2 and stage==3:badge('بطل البطولة')
    if mode==3:s['best']=max(s['best'],stage+1)
    if mode==6:badge('قاهر العمالقة')
    if mode==4 and stage in (2,4):
        key=16 if stage==2 else 17
        if key not in s['unlocked']:s['unlocked'].append(key)
        badge('تحرير '+('أطلس' if key==16 else 'سديم'))
        if stage==4:badge('استعدت الغروب')
    state(c,uid,s)
def avatar(a):
    if not isinstance(a,dict):abort(400)
    for k,n in dict(base=16,head=8,hair=2,coat=4).items():
        if type(a.get(k))!=int or not 0<=a[k]<n:abort(400)
    for k in ['col','dark']:
        if not re.fullmatch('#[0-9a-fA-F]{6}',str(a.get(k))):abort(400)
    return {k:a[k] for k in ['col','dark','base','head','hair','coat']}
@app.post('/api/<action>')
def api(action):
    data=request.json
    with db() as c:
        r=current(c)
        if action=='logout':
            c.execute('DELETE FROM sessions WHERE hash=?',(digest(request.cookies.get('duel','')),))
            res=jsonify(client=CLIENT);res.delete_cookie('duel');return res
        if action=='me':return profile(c,r['id']) if r else jsonify(client=CLIENT)
        if action=='register':return password(c,create(c,namefield()))
        if action in ('login','reset'):
            row=c.execute('SELECT c.* FROM credentials c JOIN players p ON c.player=p.id WHERE p.handle=?',(namefield().casefold(),)).fetchone()
            if action=='reset':
                if not row or not secrets.compare_digest(row['recovery'],digest(string('code').strip())):abort(401)
                return password(c,row['player'])
            if not row or not check_password_hash(row['password'],string('password')):abort(401)
            return profile(c,row['player'],True)
        if not r or r['id']!=data.get('id'):abort(401)
        uid=r['id'];s=migrate(r['state'])
        if action=='password':
            old=c.execute('SELECT password FROM credentials WHERE player=?',(uid,)).fetchone()
            if old and not check_password_hash(old[0],string('old')):abort(401)
            return password(c,uid)
        if action=='name':
            n=namefield()
            try:c.execute('UPDATE players SET name=?,handle=? WHERE id=?',(n,n.casefold(),uid))
            except sqlite3.IntegrityError:abort(409)
        elif action=='avatar':s['avatar']=avatar(data.get('avatar'))
        elif action=='combo':
            if 'خمس ضربات' not in s['ach']:s['ach'].append('خمس ضربات')
        elif action=='buy':
            k=string('item')
            if k not in COST:abort(400)
            if not s['items'].get(k):
                g,x=COST[k]
                if s['gold']<g or s['points']<x:abort(409)
                s['gold']-=g;s['points']-=x;s['items'][k]=1
            if k in 'swa':s['equip'][k]=bool(data.get('equip',True))
        elif action=='win':
            mode=data.get('mode');stage=data.get('stage',0);event=string('event')
            if type(mode)!=int or mode not in (0,2,3,4,5,6) or not re.fullmatch('[a-f0-9]{32}',event):abort(400)
            if type(stage)!=int or not 0<=stage<{2:4,3:100000,4:5}.get(mode,1):abort(400)
            if c.execute('SELECT count(*) FROM wins WHERE player=? AND at>?',(uid,time.time()-60)).fetchone()[0]>=30:abort(429)
            award(c,uid,event,mode,stage)
            return profile(c,uid)
        else:abort(404)
        if action!='win':state(c,uid,s)
        return profile(c,uid)
SCRIPT=(ROOT/'engine.js').read_text(encoding='utf-8-sig')
rooms={};guard=threading.Lock()
class Match:
    def __init__(self,power,now):
        self.power=power;self.tokens=[];self.kits=[];self.names=[];self.ids=[];self.seen=[]
        self.last=now;self.ctx=None;self.winner=None;self.event=secrets.token_hex(16)
    def join(self,now):
        if len(self.tokens)>=2:abort(409)
        with db() as c:
            row=current(c)
            if request.json.get('guest') or not row:
                uid=None;name='ضيف_'+secrets.token_hex(2)
                s=empty();s.update(avatar=avatar(request.json.get('avatar')),items=dict.fromkeys(COST,1))
            else:
                uid=row['id'];name=row['name'];s=migrate(row['state'])
                if uid in self.ids:abort(409)
            kit={k:s[k] for k in ('items','avatar','total','equip')}
            if not kit['avatar']:abort(400)
        return self.add(uid,name,kit,now)

    def add(self,uid,name,kit,now):
        self.names.append(name);self.ids.append(uid);self.kits.append(kit)
        self.tokens.append(secrets.token_urlsafe(24));self.seen.append(now)
        if len(self.tokens)==2:
            self.ctx=quickjs.Context()
            self.ctx.set_memory_limit(12*1024*1024)
            self.ctx.eval(SCRIPT)
            self.handle=self.ctx.get('drive')
            self.last=now
            self.handle(json.dumps(dict(kits=self.kits,power=self.power,names=self.names)))
        return self.tokens[-1]
    def tick(self,i,now,cmd):
        if not self.ctx:return dict(peer=False)
        elapsed=max(0,now-self.last);self.last=now
        packet=json.loads(self.handle(json.dumps(dict(dt=min(10,elapsed),i=i,cmd=cmd))))
        if packet['mode']=='end' and self.winner is None:
            self.winner=packet['score'].index(2)
            with db() as c:award(c,self.ids[self.winner],self.event,0)
        return dict(peer=True,names=self.names,data=packet)

def friendship(c,uid,other):
    return c.execute(
        'SELECT * FROM friendship WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)',
        (uid,other,other,uid),
    ).fetchone()

def social_list(c,uid):
    relationships=c.execute("""
        SELECT p.id,p.name,f.sender,f.accepted FROM friendship f
        JOIN players p ON p.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
        WHERE f.sender=? OR f.recipient=? ORDER BY p.name
    """,(uid,uid,uid))
    result=dict(friends=[],incoming=[],outgoing=[],invites=[],sent=[])
    for row in relationships:
        key='friends' if row['accepted'] else 'outgoing' if row['sender']==uid else 'incoming'
        result[key].append(dict(id=row['id'],name=row['name']))
    challenges=c.execute("""
        SELECT p.id,p.name,d.sender,d.room FROM challenge d
        JOIN players p ON p.id=CASE WHEN d.sender=? THEN d.recipient ELSE d.sender END
        WHERE d.sender=? OR (d.recipient=? AND d.room IS NULL) ORDER BY p.name
    """,(uid,uid,uid))
    for row in challenges:
        if row['room']:
            match=rooms.get(row['room'])
            if match and match.winner is None:
                result['ready']=dict(id=row['id'],name=row['name'])
        else:
            result['sent' if row['sender']==uid else 'invites'].append(
                dict(id=row['id'],name=row['name']))
    return jsonify(result)

@app.post('/social')
def social():
    action=string('action')
    now=time.time()
    with guard,db() as c:
        row=current(c)
        if (not row or row['id']!=request.json.get('id') or
                not (row['sub'] or c.execute('SELECT 1 FROM credentials WHERE player=?',(row['id'],)).fetchone())):
            abort(401)
        uid=row['id']
        c.execute('DELETE FROM challenge WHERE expires<=?',(now,))
        if action=='list':
            return social_list(c,uid)
        if action=='friend':
            target=c.execute("""
                SELECT id FROM players WHERE handle=? AND
                (sub IS NOT NULL OR id IN (SELECT player FROM credentials))
            """,(namefield().casefold(),)).fetchone()
            if not target:abort(404)
            other=target['id']
            if other==uid:abort(400)
            if not friendship(c,uid,other):
                count=c.execute('SELECT count(*) FROM friendship WHERE sender=? OR recipient=?',(uid,uid)).fetchone()[0]
                if count>=100:abort(429)
                c.execute('INSERT INTO friendship(sender,recipient) VALUES(?,?)',(uid,other))
            return social_list(c,uid)
        other=string('other')
        relation=friendship(c,uid,other)
        if not relation:abort(404)
        if action=='friend-accept':
            c.execute('UPDATE friendship SET accepted=1 WHERE sender=? AND recipient=?',(other,uid))
        elif action=='friend-remove':
            c.execute('DELETE FROM friendship WHERE sender=? AND recipient=?',(relation['sender'],relation['recipient']))
            c.execute('DELETE FROM challenge WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)',
                      (uid,other,other,uid))
        elif not relation['accepted']:
            abort(403)
        elif action=='invite':
            if not migrate(row['state'])['avatar']:abort(400)
            active=c.execute('SELECT 1 FROM challenge WHERE (sender=? AND room IS NOT NULL) OR (recipient=? AND room IS NOT NULL)',(uid,uid)).fetchone()
            if active:abort(409)
            c.execute('DELETE FROM challenge WHERE sender=?',(uid,))
            c.execute('INSERT INTO challenge(sender,recipient,expires) VALUES(?,?,?)',(uid,other,now+90))
        elif action=='decline':
            c.execute('DELETE FROM challenge WHERE sender=? AND recipient=? AND room IS NULL',(other,uid))
        elif action=='cancel':
            c.execute('DELETE FROM challenge WHERE sender=? AND recipient=? AND room IS NULL',(uid,other))
        elif action=='enter':
            invite=c.execute('SELECT room FROM challenge WHERE sender=? AND recipient=?',(uid,other)).fetchone()
            match=rooms.get(invite['room']) if invite else None
            if not match or match.winner is not None:abort(409)
            match.seen[0]=time.monotonic()
            c.execute('DELETE FROM challenge WHERE sender=? AND recipient=?',(uid,other))
            return jsonify(room=invite['room'],token=match.tokens[0],power=False)
        elif action=='accept':
            invite=c.execute('SELECT * FROM challenge WHERE sender=? AND recipient=?',(other,uid)).fetchone()
            if not invite:abort(409)
            if invite['room']:
                match=rooms.get(invite['room'])
                if not match or match.winner is not None:abort(409)
                return jsonify(room=invite['room'],token=match.tokens[1],power=False)
            active=c.execute('SELECT 1 FROM challenge WHERE room IS NOT NULL AND (sender IN (?,?) OR recipient IN (?,?))',
                             (uid,other,uid,other)).fetchone()
            if active:abort(409)
            started=time.monotonic()
            prune_rooms(started)
            if len(rooms)>=40:abort(429)
            rival=c.execute('SELECT * FROM players WHERE id=?',(other,)).fetchone()
            match=Match(False,started)
            for account in (rival,row):
                s=migrate(account['state'])
                if not s['avatar']:abort(400)
                match.add(account['id'],account['name'],
                          {k:s[k] for k in ('items','avatar','total','equip')},started)
            code=secrets.token_hex(5).upper()
            rooms[code]=match
            c.execute('UPDATE challenge SET room=?,expires=? WHERE sender=? AND recipient=?',(code,now+12,other,uid))
            c.execute('DELETE FROM challenge WHERE sender=? AND room IS NULL',(uid,))
            return jsonify(room=code,token=match.tokens[1],power=False)
        else:
            abort(400)
        return social_list(c,uid)

def prune_rooms(now):
    for code,match in list(rooms.items()):
        if now-max(match.seen)>50:del rooms[code]

@app.post('/room')
def room():
    now=time.monotonic()
    body=request.json;action=string('action');code=string('room')
    with guard:
        prune_rooms(now)
        if action=='create':
            if len(rooms)>=40:abort(429)
            code=secrets.token_hex(5).upper();r=Match(body.get('power') is True,now)
            token=r.join(now);rooms[code]=r
            return jsonify(room=code,token=token,power=r.power)
        r=rooms.get(code)
        if not r:abort(404)
        if action=='join':return jsonify(room=code,token=r.join(now),power=r.power)
        if string('token') not in r.tokens:abort(403)
        i=r.tokens.index(string('token'))
        if action=='leave':
            if not r.ctx:del rooms[code];return jsonify(ok=True)
            r.seen[i]=now-20
            return jsonify(r.tick(i,now,{'out':i}))
        if action!='tick':abort(400)
        expired=now-r.seen[i]>12
        r.seen[i]=now
        if not r.ctx:return jsonify(peer=False)
        if expired or now-r.seen[1-i]>12:
            return jsonify(r.tick(i,now,{'out':i if expired else 1-i}))
        batch=body.get('data',[])
        if not isinstance(batch,list) or len(batch)>80:abort(400)
        valid=[]
        for e in batch:
            if isinstance(e,list) and len(e)>=2 and type(e[0])==int and -1<=e[0]<=18:
                valid.append([e[0],int(bool(e[1])),e[2] if len(e)>2 and e[2] in ('pick','fighter','ready','stage') else ''])
        return jsonify(r.tick(i,now,{'batch':valid}))

@socketio.on('room_tick')
def websocket_room_tick(body):
    """Low-overhead equivalent of POST /room?action=tick for live matches."""
    if not isinstance(body,dict):
        return dict(error='bad request')
    now=time.monotonic()
    code=body.get('room','')
    token=body.get('token','')
    with guard:
        prune_rooms(now)
        r=rooms.get(code)
        if not r:
            return dict(error='room not found')
        if token not in r.tokens:
            return dict(error='forbidden')
        i=r.tokens.index(token)
        r.seen[i]=now
        if not r.ctx:
            return dict(peer=False)
        if now-r.seen[1-i]>12:
            return r.tick(i,now,{'out':1-i})
        batch=body.get('data',[])
        if not isinstance(batch,list) or len(batch)>80:
            return dict(error='bad request')
        valid=[]
        for e in batch:
            if isinstance(e,list) and len(e)>=2 and type(e[0])==int and -1<=e[0]<=18:
                valid.append([e[0],int(bool(e[1])),e[2] if len(e)>2 and e[2] in ('pick','fighter','ready','stage') else ''])
        return r.tick(i,now,{'batch':valid})
if __name__=='__main__':
    import sys,socket
    lan='--lan' in sys.argv
    print('http://127.0.0.1:8787',flush=True)
    if lan:
        for addr in socket.gethostbyname_ex(socket.gethostname())[2]:print('http://'+addr+':8787')
    socketio.run(app,host='0.0.0.0' if lan else '127.0.0.1',port=int(os.getenv('PORT','8787')),allow_unsafe_werkzeug=True)
