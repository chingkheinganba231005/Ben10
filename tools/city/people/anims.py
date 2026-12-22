# the crowd's own small set of motion clips (22 bones), cut out of the game's animation banks
import json, numpy as np, os, sys
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../public/assets/anim/'); OUT=sys.argv[1]; C=json.load(open(A+'banks.json')); U=json.load(open(A+'ual.json')); ub=open(A+'ual.bin','rb').read(); B={}
BONES=C['banks']['loops']['bones']; where={n:b for b,v in C['banks'].items() for n in v['clips']}
def get(n, t0=0, t1=None):
    if n in U['clips']:
        c=U['clips'][n]; nb=len(U['bones']); q=np.frombuffer(ub,'<i2',c['frames']*nb*4,c['q']).reshape(c['frames'],nb,4); q=q[:,[U['bones'].index(b) for b in BONES]]; h=np.frombuffer(ub,'<i2',c['frames']*3,c['h']).reshape(-1,3)
    else:
        b=where[n]; B.setdefault(b,open(A+b+'.bin','rb').read()); v=C['banks'][b]; c=v['clips'][n]; nb=len(v['bones']); q=np.frombuffer(B[b],'<i2',c['frames']*nb*4,c['q']).reshape(c['frames'],nb,4); q=q[:,[v['bones'].index(x) for x in BONES]]; h=np.frombuffer(B[b],'<i2',c['frames']*3,c['h']).reshape(-1,3)
    i0=int(t0*30); i1=c['frames'] if t1 is None else min(c['frames'],int(t1*30)+1); return q[i0:i1],h[i0:i1],c
# name in the game: (source clip, from, to)
W={'m':['BN2_Walk_Normal_1','BN2_Walk_Normal_3','BN1_Walk_Normal_2','CMU_35_01_walk','CMU_07_01_walk','CMU_39_01_walk','CMU_08_02_walk','BN1_Walk_Masculinity','BN2_Walk_Masculine_1'],
   'f':['BN2_Walk_Feminine_1','BN2_Walk_Feminine_2','BN2_Walk_Feminine_3','BN2_Walk_Youthful_3','CMU_38_01_walk','CMU_35_01_walk'],
   'o':['BN2_Walk_Elderly_1','BN2_Walk_Elderly_3','BN2_Walk_Exhausted_2']}
R={'m':['BN2_Run_Normal_1','BN2_Run_Masculine_1','CMU_35_17_run_jog'],'f':['BN2_Run_Feminine_1','BN2_Run_Youthful_2','BN1_Dash_Active'],'o':['BN2_Run_Exhausted_1']}
X={'idle':'Idle_Loop','sitUp':'Sitting_Exit','talk':'Idle_Talking_Loop','phone':'Idle_TalkingPhone_Loop','fold':'Idle_FoldArms_Loop','sit':'Sitting_Idle_Loop','sitTalk':'Sitting_Talking_Loop','no':'Idle_No_Loop','yes':'Yes','fall':'Jump_Loop','lay':'LayToIdle','hit':'Hit_Knockback','chest':'Hit_Chest','work':'Interact',
   'gasp1':'BN2_Raise_Up_Both_Hands_Normal_1','gasp2':'BN2_Raise_Up_Both_Hands_Feminine_1','wave1':('BN2_Wave_Right_Hand_Normal_1',.6,5.2),'wave2':('BN2_Wave_Right_Hand_Feminine_1',.6,5.8),'wave3':('BN2_Wave_Both_Hands_Active_1',.5,5),'guide':'BN1_Guide_Normal','respond':'BN1_Respond_Normal','bow':('BN1_Bow_Normal',.4,3.6),'talk2':('BN1_Guide_Happy',0,3.4),'getup1':('CMU_140_08_Get_Up_From_Ground_Laying_on_Back',0,3.7),'getup2':('CMU_140_01_Get_Up_Face_Down',0,3.5)}
H={'bones':BONES,'walk':{},'run':{},'clips':{}}; out=b''
def dq(q): q=q.astype(float); return q/np.linalg.norm(q,axis=-1,keepdims=True)
def mul(a,b): ax,ay,az,aw=np.moveaxis(a,-1,0); bx,by,bz,bw=np.moveaxis(b,-1,0); return np.stack([aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw,aw*bw-ax*bx-ay*by-az*bz],-1)
def about(ax,deg): a=np.radians(deg)/2; v=np.array(ax,float)*np.sin(a); return np.array([*v,np.cos(a)])
PAR=[-1,0,1,2,3,4,3,6,7,8,0,10,11,12,3,14,15,16,0,18,19,20]; BODY=np.array([g for g in json.load(open(OUT+'/../people.json'))['geo'] if g['name']=='vest'][0]['joints'],float)
def rot(q,v): u=q[...,:3]; return v+2*np.cross(u,np.cross(u,v)+q[...,3:]*v)
def fk(q):
    P=np.zeros((len(q),22,3)); P[:,0]=BODY[0]
    for i in range(1,22): P[:,i]=P[:,PAR[i]]+rot(q[:,PAR[i]],np.repeat((BODY[i]-BODY[PAR[i]])[None],len(q),0))
    return P
def tidy(q,kind,who):
    """Motion capture of actors overdoing it, brought back to how people on a street hold themselves: no more than a slight
    lean, the head over the shoulders, arms hanging beside the body, wrists in line."""
    q=dq(q).copy(); n=len(q); ang=lambda P,a,b: np.degrees(np.arctan2(P[:,b,2]-P[:,a,2],P[:,b,1]-P[:,a,1])).mean(); tw=lambda bones,ax,d: [q.__setitem__((slice(None),i),mul(np.repeat(about(ax,d*k)[None],n,0),q[:,i])) for i,k in bones]; run=kind=='r'; old=who=='o'
    L=ang(fk(q),0,4); d=L-min(L,(12 if run else 9 if old else 3.5)); tw([(0,.35),(1,.7)]+[(i,1) for i in (2,3,4,5,6,7,8,9,14,15,16,17)],(1,0,0),-d)
    N=ang(fk(q),4,5); tw([(4,1)],(1,0,0),-(N-min(max(N,6),18 if run else 20 if old else 12))); f=rot(q[:,5],np.repeat(np.array([[0,0,1.]]),n,0)); down=np.degrees(np.arctan2(-f[:,1],f[:,2])).mean(); tw([(5,1)],(1,0,0),-(down-min(max(down,-3),6 if run else 9 if old else 2.5)))
    for s,b in ((1,(7,8,9)),(-1,(15,16,17))):
        for i in range(n): # wrist nearly straight
            a,c=q[i,b[1]],q[i,b[2]]; c=c if (a*c).sum()>0 else -c; m=c*.42+a*.58; q[i,b[2]]=m/np.linalg.norm(m)
        P=fk(q); out_=s*(P[:,b[2],0]-P[:,0,0]); arm=np.linalg.norm(BODY[b[2]]-BODY[b[0]]); want=.235 if run else .205 if who=='m' else .195; t=np.degrees(np.arcsin(np.clip((out_.mean()-want)/arm,-.35,.35))); t=t if t>0 else t*.7; tw([(i,1) for i in b],(0,0,1),-s*t)
        P=fk(q); lo=(s*(P[:,b[2],0]-P[:,0,0])).min(); need=(.0 if run else .165)-lo
        if need>0: tw([(i,1) for i in b],(0,0,1),s*np.degrees(np.arcsin(min(.3,need/arm))))
    return q
def add(name, src):
    global out
    n,t0,t1=(src if isinstance(src,tuple) else (src,0,None)); q,h,c=get(n,t0,t1)
    if name[0] in 'wr' and name[-1].isdigit() and name[1] in 'mfo': q=np.round(tidy(q,name[0],name[1])*32767)
    H['clips'][name]={'n':len(q),'dur':round((len(q)-1)/30,4),'speed':round(c.get('speed',0),4),'src':n,'q':len(out)}; out+=q.astype('<i2').tobytes(); H['clips'][name]['h']=len(out); out+=h.astype('<i2').tobytes(); out+=b'\0'*(-len(out)%4)
for k,l in W.items(): H['walk'][k]=[]; [ (add(f'w{k}{i}',n), H['walk'][k].append(f'w{k}{i}')) for i,n in enumerate(l)]
for k,l in R.items(): H['run'][k]=[]; [ (add(f'r{k}{i}',n), H['run'][k].append(f'r{k}{i}')) for i,n in enumerate(l)]
LEG=[0,10,11,12,13,18,19,20,21]
def store(name,q,h,src):
    global out
    q=np.round(dq(q)*32767).astype('<i2'); h=np.round(h).astype('<i2'); H['clips'][name]={'n':len(q),'dur':round((len(q)-1)/30,4),'speed':0,'src':src,'q':len(out)}; out+=q.tobytes(); H['clips'][name]['h']=len(out); out+=h.tobytes(); out+=b'\0'*(-len(out)%4)
def stance(n,f=0,wide=2.2,out_=6):  # a real standing pose out of a motion clip, feet a hand's width further apart, toes turned out a little
    q,h,_=get(n); q=dq(q[f]).copy(); h=h[f].astype(float).copy()
    for s,b in ((1,(10,11)),(-1,(18,19))):
        for i in b: q[i]=mul(about((0,0,1),s*wide),q[i])
        for i in range(b[0],b[0]+4): q[i]=mul(about((0,1,0),s*out_*(1 if i>b[0]+1 else .5)),q[i])
    h[0]=h[2]=0; return q,h
idq,idh,_=get('Idle_Loop'); idq=dq(idq); inv=idq[0]*np.array([-1,-1,-1,1])
def breathe(S,k=1.0):  # the idle loop's own breathing and sway, laid over another pose
    D=mul(idq,inv[None]); D=dq(D*np.array([k,k,k,1.0])); D[:,LEG]=[0,0,0,1]; return mul(D,np.repeat(S[None],len(idq),0))
ST=[stance('BN1_Respond_Normal'),stance('BN1_Guide_Normal'),stance('BN2_Raise_Up_Both_Hands_Normal_1',0,2.6),stance('BN2_Raise_Up_Both_Hands_Feminine_1',0,1.6,3),stance('BN2_Wave_Right_Hand_Normal_1',0,2.6)]
H['stand']=[]
for i,(S,h) in enumerate(ST): store(f's{i}',breathe(S),np.repeat(h[None],len(idq),0),'stand'); H['stand'].append(f's{i}')
for name,src,k in (('talk','Idle_Talking_Loop',0),('phone','Idle_TalkingPhone_Loop',2),('fold','Idle_FoldArms_Loop',4),('no','Idle_No_Loop',1),('yes','Yes',2)):  # gestures of the library on those legs
    q,_,_=get(src); q=dq(q); S,h=ST[k]; q[:,LEG]=S[LEG]; store(name,q,np.repeat(h[None],len(q),0),src)
    X.pop(name,None)
X.pop('idle')
for k,s_ in X.items():
    if k in ('sit','sitTalk'): q,h,_=get(s_); h=h.astype(float).copy(); h[:,0]=h[:,2]=0; store(k,q,h,s_)                 # the seat decides where they sit
    elif k in ('getup1','getup2'): q,h,_=get(*s_); h=h.astype(float).copy(); h[:,0]-=h[-1,0]; h[:,2]-=h[-1,2]; store(k,q,h,s_[0])  # ends over the spot where they stand
    else: add(k,s_)
# longer, unhurried ones at half the frame rate; the actor's wandering about is taken out, his swaying stays
def slow(name,src,t0,t1,keep=0,lean=True):
    q,h,_=get(src,t0,t1); q=dq(q).copy(); h=h.astype(float).copy(); n=len(q); yaw0=0; f=rot(q[:,0],np.repeat(np.array([[0,0,1.]]),n,0)).mean(0); a=np.degrees(np.arctan2(f[0],f[2])); q=mul(np.broadcast_to(about((0,1,0),-a),q.shape),q); c,s1=np.cos(np.radians(-a)),np.sin(np.radians(-a)); x,z=h[:,0].copy(),h[:,2].copy(); h[:,0]=c*x+s1*z; h[:,2]=-s1*x+c*z
    t=np.linspace(0,1,n); span=[h[:,k].max()-h[:,k].min() for k in (0,2)]
    for k in (0,2):
        if not keep: h[:,k]-=h[0,k]+(h[-1,k]-h[0,k])*t; h[:,k]-=h[:,k].mean()
        else: h[:,k]-=h[0,k]
    print(name,'turned',round(a),'span',[round(v/8192,2) for v in span],'travel',round((h[-1,2])/8192,2)); store(name,q[::2],h[::2],src); H['clips'][name]['dur']=round((n-1)//2*2/30,4)
slow('bus1','CMU_40_10_wait_for_bus',8,18); slow('fear2','CMU_79_73_scared',0,8); slow('trip','CMU_104_13_StumbleWalk',0,1.35,1)
# ---- in the water (tools/anim/swim.py)
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../anim')); import swim as SW
for k,(q,h) in SW.make(get).items(): store(k,q,h,'CMU_79_03_swimming')
# ---- arms solved to a point: hands that hold a phone, a cup, or cover the head
def basis(d,h): d=d/np.linalg.norm(d); h=h-d*(h@d); h/=np.linalg.norm(h); return np.stack([d,h,np.cross(d,h)],1)
def quat(M):
    t=np.trace(M)
    if t>0: s_=np.sqrt(t+1)*2; q=[(M[2,1]-M[1,2])/s_,(M[0,2]-M[2,0])/s_,(M[1,0]-M[0,1])/s_,s_/4]
    else:
        i=int(np.argmax(np.diag(M))); j,k=(i+1)%3,(i+2)%3; s_=np.sqrt(max(1e-9,1+M[i,i]-M[j,j]-M[k,k]))*2; q=[0]*4; q[i]=s_/4; q[3]=(M[k,j]-M[j,k])/s_; q[j]=(M[j,i]+M[i,j])/s_; q[k]=(M[k,i]+M[i,k])/s_
    return np.array(q)/np.linalg.norm(q)
def reach(q,side,target,elbow,point,palm):  # one pose q[22,4]; elbow: where it should stick out to; point: direction of the fingers; palm: where the palm faces
    b=(7,8,9) if side>0 else (15,16,17); P=fk(q[None])[0]; S=P[b[0]]; a=np.linalg.norm(BODY[b[1]]-BODY[b[0]]); c=np.linalg.norm(BODY[b[2]]-BODY[b[1]]); v=np.array(target,float)-S; L=min(np.linalg.norm(v),(a+c)*.995); v=v/np.linalg.norm(v); x=(a*a-c*c+L*L)/(2*L); r=np.sqrt(max(0,a*a-x*x)); e=np.array(elbow,float); e=e-v*(e@v); e/=np.linalg.norm(e); E=S+v*x+e*r; H_=S+v*L; u=(E-S)/a; f=(H_-E)/c
    rest=np.array([side,0,0.]); hr=np.array([0,-side,0.]); h=np.cross(u,f); q=q.copy(); q[b[0]]=quat(basis(u,h)@basis(rest,hr).T); m=np.array(palm,float); g=np.array(point,float); hq=basis(g/np.linalg.norm(g),m)@basis(rest,np.array([0,-1.,0])).T
    q[b[2]]=quat(hq); fq=quat(basis(f,h)@basis(rest,hr).T); mm=basis(f,m)@basis(rest,np.array([0,-1.,0])).T; tq=quat(mm); tq=tq if tq@fq>0 else -tq; w=fq*.45+tq*.55; q[b[1]]=w/np.linalg.norm(w); return q  # half of the hand's turn happens in the forearm
S0,h0=ST[1]; F0=fk(S0[None])[0]; print('head',F0[5].round(2),'shoulder R',F0[15].round(2))
eye=F0[5]+np.array([0,.07,.08])
film=reach(S0,-1,eye+np.array([-.075,-.20,.31]),(-.7,-1,-.2),(.30,.75,.75),(.25,.62,-.85)); film=reach(film,1,eye+np.array([.045,-.225,.295]),(.7,-1,-.2),(-.45,.65,.8),(-.3,.65,-.7)); store('film',np.repeat(film[None],2,0),np.repeat(h0[None],2,0),'pose')
nod=S0.copy(); nod[4]=mul(about((1,0,0),10),nod[4]); nod[5]=mul(about((1,0,0),24),nod[5]); text=reach(nod,-1,(-.055,F0[2][1]+.06,.31),(-.8,-1,-.4),(.35,.45,1),(.3,1,-.5)); text=reach(text,1,(.06,F0[2][1]+.03,.30),(.8,-1,-.4),(-.45,.4,1),(-.3,1,-.4)); store('text',np.repeat(text[None],2,0),np.repeat(h0[None],2,0),'pose')
cup=reach(S0,-1,(-.17,F0[2][1]+.03,.27),(-.5,-1,-.5),(.12,.1,1),(1,.1,0)); store('cup',np.repeat(cup[None],2,0),np.repeat(h0[None],2,0),'pose')
q,h,_=get('Crouch_Idle_Loop'); q=dq(q)[::2].copy(); h=h.astype(float)[::2].copy(); h[:,0]=h[:,2]=0
for k in range(len(q)):
    for i,d in ((3,8),(4,16),(5,20),(6,8),(14,8)): q[k,i]=mul(about((1,0,0),d),q[k,i])
    P=fk(q[k][None])[0]; R=lambda v,k=k: rot(q[k,5][None],np.array(v,float)[None])[0]; top=P[5]
    for sd in (1,-1): q[k]=reach(q[k],sd,top+R((sd*.075,.20,.045)),R((sd*1.,-.35,.55)),R((-sd*.55,.35,-.75)),R((-sd*.35,-1,-.1)))
store('cower',q,h,'pose'); H['clips']['cower']['dur']=round((len(q)-1)*2/30,4)
# up a ladder: hands and feet solved onto rungs that pass by; one round climbs two rungs (.6 m) in 1.2 s
def leg(q,side,target,out_=.25):
    b=(10,11,12,13) if side>0 else (18,19,20,21); P=fk(q[None])[0]; H=P[b[0]]; a=np.linalg.norm(BODY[b[1]]-BODY[b[0]]); c=np.linalg.norm(BODY[b[2]]-BODY[b[1]]); v=np.array(target,float)-H; L=min(np.linalg.norm(v),(a+c)*.995); v=v/np.linalg.norm(v); n=np.array([side*out_,0,1.]); n-=v*(n@v); n/=np.linalg.norm(n)
    k=(a*a+L*L-c*c)/(2*a*L); d=v*k+n*np.sqrt(max(0,1-k*k)); K=H+d*a; f=(H+v*L-K); f/=np.linalg.norm(f); hinge=np.cross(n,v); q=q.copy(); rest=lambda i,j: (BODY[j]-BODY[i])/np.linalg.norm(BODY[j]-BODY[i]); rh=np.array([-1.,0,0]) if hinge[0]<0 else np.array([1.,0,0])
    q[b[0]]=quat(basis(d,hinge)@basis(rest(b[0],b[1]),rh).T); q[b[1]]=quat(basis(f,hinge)@basis(rest(b[1],b[2]),rh).T); q[b[2]]=about((1,0,0),-9); q[b[3]]=about((1,0,0),-14); return q
S0,h0=ST[0]; N=36; Q=[]; Hs=[]; ez=lambda u: np.clip(u,0,1)**2*(3-2*np.clip(u,0,1)); sh=BODY[7][1]
for i in range(N+1):
    u=(i%N)/N; q=S0.copy(); sway=np.sin(2*np.pi*(u+.05)); q[[0,1,2,3]]=mul(np.repeat(about((0,0,1),2.5*sway)[None],4,0),np.repeat(about((1,0,0),7)[None],4,0)); q[4]=about((1,0,0),2); q[5]=about((1,0,0),-14); h=np.array([-.02*sway*8192,-.02*8192,.0])
    def rung(ph,mid):  # height on the body of a limb that holds on for 3/5 of a round, then takes the next rung but one
        v=(u-ph)%1; w=ez(v/.4); return mid+.6*(w-v)-.0, np.sin(np.pi*min(1,v/.4))
    for sd,ph in ((1,.0),(-1,.5)):
        y,o_=rung(ph,sh+.10); q=reach(q,sd,(sd*.19,y,.40-.07*o_),(sd*.9,-1,-.2),(0,.75,.65),(-sd*.15,-.75,.65))
    for sd,ph in ((-1,.07),(1,.57)):
        y,o_=rung(ph,.33); q=leg(q,sd,(sd*.12,y,.285-.10*o_))
    Q.append(q); Hs.append(h)
store('ladder',np.array(Q),np.array(Hs),'solved'); H['clips']['ladder']['speed']=round(.5/BODY[0][1],4)
open(OUT+'/people_anim.bin','wb').write(out); json.dump(H,open(OUT+'/people_anim.json','w'),separators=(',',':')); print(len(H['clips']),'clips',len(out)//1024,'KB'); 
