// ─────────────────────────────────────────────────────────────────────────────
//  auth-pages.jsx  —  Landing · Login · Signup
//
//  Props (on the default export <AuthPages>):
//    onLogin(userData)  — called when the user successfully authenticates.
//                         Root (main.jsx) stores the session and renders <App>.
//
//  Internal routing between Landing / Login / Signup is handled with a simple
//  useState — no React Router needed.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  GitBranch, Sparkles, Mic, Upload, ArrowRight, Check,
  Eye, EyeOff, Zap, Brain, Share2, Star,
} from 'lucide-react';

const API_BASE = 'http://localhost:8000';

/* ═══════════════════════════════════════════════
   DESIGN TOKENS  (mirrors App.jsx exactly)
═══════════════════════════════════════════════ */
const T = {
  bg:               '#080c18',
  glassBg:          'rgba(255,255,255,0.04)',
  glassBorder:      'rgba(255,255,255,0.10)',
  glassBorderHover: 'rgba(255,255,255,0.22)',
  textPrimary:      '#f1f5f9',
  textSecondary:    '#94a3b8',
  textMuted:        '#64748b',
  accent:           '#6366f1',
  accentCyan:       '#22d3ee',
  accentOrange:     '#f97316',
  nodeBg:           'rgba(15,23,42,0.92)',
  inputBg:          'rgba(255,255,255,0.05)',
  dot:              '#1e293b',
};

const GRAD  = `linear-gradient(135deg, ${T.accent}, ${T.accentCyan})`;
const GRAD2 = `linear-gradient(135deg, ${T.accent}, #8b5cf6)`;

/* ═══════════════════════════════════════════════
   SHARED MICRO-COMPONENTS
═══════════════════════════════════════════════ */
const Logo = ({ onClick }) => (
  <div onClick={onClick} style={{ display:'flex', alignItems:'center', gap:10, cursor: onClick ? 'pointer' : 'default' }}>
    <div style={{ width:34, height:34, borderRadius:10, background:GRAD, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:`0 0 20px ${T.accent}55` }}>
      <GitBranch size={18} color="#fff"/>
    </div>
    <div>
      <div style={{ fontSize:16, fontWeight:800, color:T.textPrimary, letterSpacing:'-0.5px', lineHeight:1 }}>MindFlow</div>
      <div style={{ fontSize:10, color:T.textMuted, letterSpacing:1, textTransform:'uppercase', lineHeight:1.4 }}>AI Studio</div>
    </div>
  </div>
);

const GlassCard = ({ children, style = {}, hover = false }) => {
  const [hov, setHov] = useState(false);
  return (
    <div
      onMouseEnter={() => hover && setHov(true)}
      onMouseLeave={() => hover && setHov(false)}
      style={{
        background: T.glassBg, border: `1px solid ${hov ? T.glassBorderHover : T.glassBorder}`,
        borderRadius:16, backdropFilter:'blur(20px)',
        transition:'border-color .25s, box-shadow .25s, transform .25s',
        boxShadow: hov ? `0 8px 40px ${T.accent}22` : '0 4px 20px rgba(0,0,0,.3)',
        transform: hov ? 'translateY(-2px)' : 'none', ...style,
      }}
    >{children}</div>
  );
};

const PrimaryBtn = ({ children, onClick, disabled, loading, fullWidth, size='md', style={} }) => {
  const [hov, setHov] = useState(false);
  const p  = size==='lg' ? '14px 32px' : '11px 24px';
  const fs = size==='lg' ? 15 : 13;
  return (
    <button onClick={onClick} disabled={disabled||loading}
      onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
      style={{
        display:'flex', alignItems:'center', justifyContent:'center', gap:8,
        padding:p, borderRadius:10, border:'none',
        cursor:(disabled||loading)?'not-allowed':'pointer',
        background:GRAD2, color:'#fff', fontSize:fs, fontWeight:700,
        width:fullWidth?'100%':'auto', opacity:(disabled||loading)?0.55:1,
        boxShadow: hov&&!disabled ? `0 6px 28px ${T.accent}66` : `0 4px 20px ${T.accent}44`,
        transform: hov&&!disabled ? 'translateY(-1px)' : 'none',
        transition:'all .2s', fontFamily:"'DM Sans',sans-serif", ...style,
      }}>
      {loading
        ? <><span style={{width:14,height:14,border:'2px solid #fff4',borderTopColor:'#fff',borderRadius:'50%',display:'inline-block',animation:'spin .8s linear infinite'}}/> Loading…</>
        : children}
    </button>
  );
};

const GhostBtn = ({ children, onClick, fullWidth, style={} }) => {
  const [hov, setHov] = useState(false);
  return (
    <button onClick={onClick}
      onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
      style={{
        display:'flex', alignItems:'center', justifyContent:'center', gap:8,
        padding:'11px 24px', borderRadius:10, cursor:'pointer',
        background: hov ? T.glassBg : 'transparent',
        border:`1px solid ${hov ? T.glassBorderHover : T.glassBorder}`,
        color:T.textSecondary, fontSize:13, fontWeight:600,
        width:fullWidth?'100%':'auto',
        transition:'all .2s', fontFamily:"'DM Sans',sans-serif", ...style,
      }}>{children}</button>
  );
};

const InputField = ({ label, type:typeProp='text', placeholder, value, onChange, error, icon }) => {
  const [focused, setFocused] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const type = typeProp==='password' ? (showPwd?'text':'password') : typeProp;
  return (
    <div style={{display:'flex',flexDirection:'column',gap:6}}>
      {label && <label style={{fontSize:12,fontWeight:600,color:T.textSecondary,letterSpacing:.3}}>{label}</label>}
      <div style={{position:'relative'}}>
        {icon && <div style={{position:'absolute',left:12,top:'50%',transform:'translateY(-50%)',color:focused?T.accent:T.textMuted,transition:'color .2s'}}>{icon}</div>}
        <input type={type} placeholder={placeholder} value={value}
          onChange={e=>onChange(e.target.value)}
          onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
          style={{
            width:'100%', padding:`11px ${typeProp==='password'?'40px':'14px'} 11px ${icon?'40px':'14px'}`,
            borderRadius:10, outline:'none', fontFamily:"'DM Sans',sans-serif", fontSize:13,
            background:T.inputBg,
            border:`1px solid ${error?'#f43f5e88':focused?T.accent+'88':T.glassBorder}`,
            color:T.textPrimary, boxSizing:'border-box',
            boxShadow: focused ? `0 0 0 3px ${error?'#f43f5e':T.accent}22` : 'none',
            transition:'border-color .2s, box-shadow .2s',
          }}/>
        {typeProp==='password' && (
          <button
            type="button"
            aria-label={showPwd ? 'Hide password' : 'Show password'}
            onMouseDown={(e)=>e.preventDefault()}
            onClick={()=>setShowPwd(s=>!s)}
            style={{
              position:'absolute',right:10,top:'50%',transform:'translateY(-50%)',
              width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',
              background:focused?`${T.accent}18`:'transparent',border:'none',borderRadius:7,
              cursor:'pointer',color:focused?T.accent:T.textMuted,padding:0,zIndex:2,
              transition:'background .2s, color .2s',
            }}>
            {showPwd ? <EyeOff size={15}/> : <Eye size={15}/>}
          </button>
        )}
      </div>
      {error && <span style={{fontSize:11,color:'#f43f5e',fontWeight:500}}>{error}</span>}
    </div>
  );
};

const Divider = ({label}) => (
  <div style={{display:'flex',alignItems:'center',gap:12,margin:'4px 0'}}>
    <div style={{flex:1,height:1,background:T.glassBorder}}/>
    <span style={{fontSize:11,color:T.textMuted,fontWeight:600,letterSpacing:.5}}>{label}</span>
    <div style={{flex:1,height:1,background:T.glassBorder}}/>
  </div>
);

const DotGrid = () => (
  <div style={{position:'fixed',inset:0,zIndex:0,pointerEvents:'none',backgroundImage:`radial-gradient(circle, ${T.dot} 1px, transparent 1px)`,backgroundSize:'24px 24px',opacity:.6}}/>
);

const Orbs = () => (
  <>
    <div style={{position:'fixed',top:'-15%',left:'-10%',width:600,height:600,borderRadius:'50%',background:`radial-gradient(circle, ${T.accent}22 0%, transparent 70%)`,pointerEvents:'none',zIndex:0}}/>
    <div style={{position:'fixed',bottom:'-10%',right:'-5%',width:500,height:500,borderRadius:'50%',background:`radial-gradient(circle, ${T.accentCyan}18 0%, transparent 70%)`,pointerEvents:'none',zIndex:0}}/>
    <div style={{position:'fixed',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:800,height:400,borderRadius:'50%',background:`radial-gradient(ellipse, ${T.accent}08 0%, transparent 60%)`,pointerEvents:'none',zIndex:0}}/>
  </>
);

const SectionLabel = ({text}) => (
  <div style={{display:'inline-flex',alignItems:'center',gap:6,padding:'5px 12px',borderRadius:50,background:`${T.accent}18`,border:`1px solid ${T.accent}33`,fontSize:11,fontWeight:700,color:T.accent,letterSpacing:1,textTransform:'uppercase',marginBottom:16}}>
    {text}
  </div>
);

const h2Style = {fontSize:'clamp(26px,4vw,40px)',fontWeight:900,margin:'0 0 12px',letterSpacing:'-1px',color:T.textPrimary,textAlign:'center'};
const subStyle = {fontSize:15,color:T.textSecondary,margin:'0 auto',maxWidth:540,lineHeight:1.65,textAlign:'center'};

const GoogleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
  </svg>
);

/* Inline SVG icon helpers */
const IconLock = () => (<svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>);
const IconMail = () => (<svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2z"/><polyline points="22,6 12,13 2,6"/></svg>);
const IconUser = () => (<svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>);
const IconCheckCircle = () => (<svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M9 12l2 2 4-4"/><path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9 9 4.03 9 9z"/></svg>);

const GlobalStyles = () => (
  <style>{`
    @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800;900&display=swap');
    *,*::before,*::after{box-sizing:border-box}
    html{scroll-behavior:smooth} body{margin:0}
    @keyframes spin{to{transform:rotate(360deg)}}
    @keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
    input::placeholder{color:#475569}
    input:-webkit-autofill{-webkit-box-shadow:0 0 0 1000px ${T.inputBg} inset;-webkit-text-fill-color:${T.textPrimary}}
    ::-webkit-scrollbar{width:4px}
    ::-webkit-scrollbar-thumb{background:rgba(255,255,255,.1);border-radius:4px}
  `}</style>
);

/* ── Hero canvas SVG mockup ── */
const FakeCanvas = () => {
  const nodes = [
    {id:'r',x:330,y:20, w:160,h:42,label:'MindFlow Project',color:'#f97316',level:0},
    {id:'a',x:60, y:120,w:130,h:38,label:'AI Engine',       color:'#6366f1',level:1},
    {id:'b',x:230,y:120,w:130,h:38,label:'Voice Input',     color:'#6366f1',level:1},
    {id:'c',x:400,y:120,w:130,h:38,label:'Canvas Editor',   color:'#6366f1',level:1},
    {id:'d',x:565,y:120,w:120,h:38,label:'Export',          color:'#6366f1',level:1},
    {id:'e',x:0,  y:218,w:120,h:34,label:'Llama 3 70B',     color:'#22d3ee',level:2},
    {id:'f',x:135,y:218,w:110,h:34,label:'Whisper STT',     color:'#22d3ee',level:2},
    {id:'g',x:255,y:218,w:110,h:34,label:'MediaRecorder',   color:'#22d3ee',level:2},
    {id:'h',x:375,y:218,w:110,h:34,label:'Dagre Layout',    color:'#a3e635',level:2},
    {id:'i',x:500,y:218,w:100,h:34,label:'SVG Export',      color:'#a3e635',level:2},
    {id:'j',x:615,y:218,w:100,h:34,label:'History',         color:'#a3e635',level:2},
  ];
  const cx = n=>n.x+n.w/2, cy = n=>n.y+n.h/2;
  const edges = [['r','a'],['r','b'],['r','c'],['r','d'],['a','e'],['a','f'],['b','g'],['c','h'],['c','i'],['d','j']];
  const find = id => nodes.find(n=>n.id===id);
  return (
    <div style={{background:T.bg,padding:'24px 16px',height:320,overflow:'hidden'}}>
      <svg width="100%" height="100%" viewBox="0 50 820 260" style={{overflow:'visible'}}>
        <defs><marker id="arr2" markerWidth="7" markerHeight="7" refX="5" refY="2.5" orient="auto"><path d="M0,0 L0,5 L7,2.5 z" fill="#6366f188"/></marker></defs>
        {edges.map(([s,t],i)=>{
          const sn=find(s),tn=find(t),x1=cx(sn),y1=sn.y+sn.h,x2=cx(tn),y2=tn.y;
          return <path key={i} d={`M${x1},${y1} C${x1},${(y1+y2)/2} ${x2},${(y1+y2)/2} ${x2},${y2}`} stroke="#6366f155" strokeWidth="1.5" fill="none" markerEnd="url(#arr2)"/>;
        })}
        {nodes.map(n=>(
          <g key={n.id}>
            <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill={T.nodeBg} stroke={n.color} strokeWidth="1.5"/>
            <text x={n.x+n.w/2} y={n.y+n.h/2+4} textAnchor="middle" fill={T.textPrimary} fontSize={n.level===0?12:10} fontWeight={n.level===0?700:500} fontFamily="DM Sans,sans-serif">{n.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════════════
   LANDING PAGE
═══════════════════════════════════════════════════════════════════════════ */
const FEATURES = [
  {icon:<Brain size={22}/>,    color:T.accent,      title:'AI-Powered Maps',   desc:'Paste any text, transcript, or idea — the LLM instantly builds a rich 3–5 level mindmap with smart topic grouping.'},
  {icon:<Mic size={22}/>,      color:'#f43f5e',     title:'Voice to Map',      desc:'Record your voice or upload an audio file. Whisper transcribes it; the AI turns your spoken words into a structured visual.'},
  {icon:<Zap size={22}/>,      color:T.accentCyan,  title:'Real-time Editing', desc:'Drag, rename, add, delete, and connect nodes live. Undo/redo, keyboard shortcuts — everything feels instant.'},
  {icon:<Upload size={22}/>,   color:T.accentOrange,title:'Media Upload',      desc:'Drop an MP3, MP4, WAV, or WebM. The backend extracts the transcript and maps the content automatically.'},
  {icon:<Share2 size={22}/>,   color:'#a3e635',     title:'Export & Share',    desc:'Download your map as SVG with one click. Crisp at any size, ready for decks, docs, or social.'},
  {icon:<Sparkles size={22}/>, color:'#8b5cf6',     title:'Smart Layout',      desc:'Dagre auto-layout arranges your nodes beautifully. Or go freeform — every node is fully draggable.'},
];

const STEPS = [
  {n:'01',title:'Input your content',   desc:'Type, paste notes, record your voice, or drop an audio/video file.'},
  {n:'02',title:'AI generates the map', desc:'The LLM extracts themes, concepts, and relationships in seconds.'},
  {n:'03',title:'Edit & explore',       desc:'Drag, expand, rename, and connect nodes on the infinite canvas.'},
  {n:'04',title:'Export & share',       desc:'Download SVG or save to history. Your work is always preserved.'},
];

const TESTIMONIALS = [
  {name:'Priya S.',role:'Product Manager',stars:5,text:'MindFlow turned my 45-min meeting recording into a clean action-item map in under a minute. I use it every day.'},
  {name:'Arjun K.',role:'Research Student',stars:5,text:'I paste my literature notes and get a fully structured concept map. It has genuinely changed how I study.'},
  {name:'Mia T.',role:'UX Designer',stars:5,text:'The canvas feels like Figma but for thinking. The voice recording feature is witchcraft — it actually works.'},
];

const LandingPage = ({onNavigate}) => {
  const [scrolled, setScrolled] = useState(false);
  useEffect(()=>{
    const h = ()=>setScrolled(window.scrollY>40);
    window.addEventListener('scroll',h);
    return ()=>window.removeEventListener('scroll',h);
  },[]);

  return (
    <div style={{minHeight:'100vh',background:T.bg,color:T.textPrimary,fontFamily:"'DM Sans',sans-serif",overflowX:'hidden'}}>
      <DotGrid/><Orbs/>

      {/* NAV */}
      <nav style={{
        position:'fixed',top:0,left:0,right:0,zIndex:100,
        background:scrolled?'rgba(8,12,28,.88)':'transparent',
        backdropFilter:scrolled?'blur(20px)':'none',
        borderBottom:scrolled?`1px solid ${T.glassBorder}`:'1px solid transparent',
        transition:'all .3s',padding:'0 24px',
      }}>
        <div style={{maxWidth:1100,margin:'0 auto',height:64,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
          <Logo/>
          <div style={{display:'flex',alignItems:'center',gap:32}}>
            {['Features','How it works','Testimonials'].map(l=>(
              <a key={l} href={`#${l.toLowerCase().replace(/ /g,'-')}`}
                style={{fontSize:13,fontWeight:600,color:T.textSecondary,textDecoration:'none',transition:'color .2s'}}
                onMouseEnter={e=>e.target.style.color=T.textPrimary}
                onMouseLeave={e=>e.target.style.color=T.textSecondary}>{l}</a>
            ))}
          </div>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <GhostBtn onClick={()=>onNavigate('login')}>Log in</GhostBtn>
            <PrimaryBtn onClick={()=>onNavigate('signup')}>Get started <ArrowRight size={14}/></PrimaryBtn>
          </div>
        </div>
      </nav>

      {/* HERO */}
      <section style={{position:'relative',zIndex:1,padding:'160px 24px 120px',textAlign:'center'}}>
        <div style={{maxWidth:760,margin:'0 auto'}}>
          <div style={{display:'inline-flex',alignItems:'center',gap:8,padding:'6px 14px',borderRadius:50,background:`${T.accent}18`,border:`1px solid ${T.accent}44`,marginBottom:28,fontSize:12,fontWeight:700,color:T.accent,letterSpacing:.5,textTransform:'uppercase'}}>
            <Sparkles size={12}/> Powered by Llama 3 + Whisper
          </div>
          <h1 style={{fontSize:'clamp(40px,6vw,72px)',fontWeight:900,lineHeight:1.08,margin:'0 0 24px',letterSpacing:'-2px',color:T.textPrimary}}>
            Turn any idea into a<br/>
            <span style={{background:GRAD,WebkitBackgroundClip:'text',WebkitTextFillColor:'transparent'}}>visual mindmap</span>
          </h1>
          <p style={{fontSize:'clamp(15px,2vw,19px)',color:T.textSecondary,lineHeight:1.7,maxWidth:560,margin:'0 auto 44px'}}>
            Speak, type, or upload — MindFlow's AI builds rich, interactive knowledge maps in seconds. Think faster. See clearer.
          </p>
          <div style={{display:'flex',gap:14,justifyContent:'center',flexWrap:'wrap'}}>
            <PrimaryBtn size="lg" onClick={()=>onNavigate('signup')}>Start for free <ArrowRight size={16}/></PrimaryBtn>
            <GhostBtn onClick={()=>onNavigate('login')} style={{padding:'14px 28px',fontSize:15}}>Sign in</GhostBtn>
          </div>
          <p style={{marginTop:20,fontSize:12,color:T.textMuted}}>No credit card required · Free forever on basic plan</p>
        </div>

        {/* Canvas preview mockup */}
        <div style={{position:'relative',maxWidth:860,margin:'72px auto 0',zIndex:1}}>
          <div style={{borderRadius:20,overflow:'hidden',border:`1px solid ${T.glassBorder}`,boxShadow:`0 40px 100px ${T.accent}22`}}>
            <div style={{background:'rgba(15,23,42,.97)',padding:'12px 16px',borderBottom:`1px solid ${T.glassBorder}`,display:'flex',alignItems:'center',gap:8}}>
              <div style={{display:'flex',gap:6}}>
                {['#f43f5e','#f97316','#a3e635'].map(c=><div key={c} style={{width:11,height:11,borderRadius:'50%',background:c}}/>)}
              </div>
              <div style={{flex:1,background:T.glassBg,borderRadius:6,padding:'4px 12px',fontSize:11,color:T.textMuted,border:`1px solid ${T.glassBorder}`}}>
                app.mindflow.ai
              </div>
            </div>
            <FakeCanvas/>
          </div>
          <div style={{position:'absolute',bottom:-40,left:'10%',right:'10%',height:80,background:`radial-gradient(ellipse, ${T.accent}33 0%, transparent 70%)`,filter:'blur(20px)',zIndex:-1}}/>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" style={{position:'relative',zIndex:1,padding:'100px 24px'}}>
        <div style={{maxWidth:1100,margin:'0 auto',textAlign:'center'}}>
          <SectionLabel text="Features"/>
          <h2 style={h2Style}>Everything you need to think visually</h2>
          <p style={subStyle}>From raw thoughts to polished maps — every tool is in one place.</p>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(300px,1fr))',gap:20,marginTop:56}}>
            {FEATURES.map((f,i)=>(
              <GlassCard key={i} hover style={{padding:'28px 26px',textAlign:'left'}}>
                <div style={{width:44,height:44,borderRadius:12,background:`${f.color}18`,border:`1px solid ${f.color}33`,display:'flex',alignItems:'center',justifyContent:'center',color:f.color,marginBottom:18}}>{f.icon}</div>
                <div style={{fontSize:15,fontWeight:700,color:T.textPrimary,marginBottom:8}}>{f.title}</div>
                <div style={{fontSize:13,color:T.textSecondary,lineHeight:1.65}}>{f.desc}</div>
              </GlassCard>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" style={{position:'relative',zIndex:1,padding:'100px 24px'}}>
        <div style={{maxWidth:800,margin:'0 auto',textAlign:'center'}}>
          <SectionLabel text="How it works"/>
          <h2 style={h2Style}>Four steps to clarity</h2>
          <p style={subStyle}>No learning curve. Works exactly how your brain does.</p>
          <div style={{display:'flex',flexDirection:'column',gap:0,marginTop:56,position:'relative'}}>
            <div style={{position:'absolute',left:35,top:24,bottom:24,width:2,background:`linear-gradient(to bottom, ${T.accent}, ${T.accentCyan})`,opacity:.25,borderRadius:2}}/>
            {STEPS.map((s,i)=>(
              <div key={i} style={{display:'flex',gap:24,alignItems:'flex-start',paddingBottom:36,position:'relative'}}>
                <div style={{width:70,flexShrink:0,display:'flex',justifyContent:'center'}}>
                  <div style={{width:44,height:44,borderRadius:12,background:GRAD,display:'flex',alignItems:'center',justifyContent:'center',fontSize:13,fontWeight:800,color:'#fff',boxShadow:`0 0 20px ${T.accent}44`}}>{s.n}</div>
                </div>
                <GlassCard style={{flex:1,padding:'20px 22px',textAlign:'left'}}>
                  <div style={{fontSize:15,fontWeight:700,color:T.textPrimary,marginBottom:6}}>{s.title}</div>
                  <div style={{fontSize:13,color:T.textSecondary,lineHeight:1.6}}>{s.desc}</div>
                </GlassCard>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* TESTIMONIALS */}
      <section id="testimonials" style={{position:'relative',zIndex:1,padding:'100px 24px'}}>
        <div style={{maxWidth:1100,margin:'0 auto',textAlign:'center'}}>
          <SectionLabel text="Testimonials"/>
          <h2 style={h2Style}>Loved by thinkers</h2>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(280px,1fr))',gap:20,marginTop:56}}>
            {TESTIMONIALS.map((t,i)=>(
              <GlassCard key={i} style={{padding:'28px 26px',textAlign:'left'}}>
                <div style={{display:'flex',gap:3,marginBottom:16}}>
                  {Array.from({length:t.stars}).map((_,j)=><Star key={j} size={13} fill={T.accentOrange} color={T.accentOrange}/>)}
                </div>
                <p style={{fontSize:14,color:T.textSecondary,lineHeight:1.7,margin:'0 0 20px',fontStyle:'italic'}}>"{t.text}"</p>
                <div>
                  <div style={{fontSize:13,fontWeight:700,color:T.textPrimary}}>{t.name}</div>
                  <div style={{fontSize:11,color:T.textMuted}}>{t.role}</div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section style={{position:'relative',zIndex:1,padding:'100px 24px',textAlign:'center'}}>
        <GlassCard style={{maxWidth:680,margin:'0 auto',padding:'60px 40px'}}>
          <div style={{width:60,height:60,borderRadius:16,background:GRAD,display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 24px',boxShadow:`0 0 30px ${T.accent}55`}}>
            <GitBranch size={28} color="#fff"/>
          </div>
          <h2 style={{fontSize:'clamp(26px,4vw,38px)',fontWeight:900,margin:'0 0 16px',letterSpacing:'-1px'}}>Ready to think in maps?</h2>
          <p style={{fontSize:15,color:T.textSecondary,margin:'0 0 36px',lineHeight:1.6}}>Join thousands who already use MindFlow to understand complex ideas faster.</p>
          <PrimaryBtn size="lg" onClick={()=>onNavigate('signup')}>Create free account <ArrowRight size={16}/></PrimaryBtn>
          <p style={{marginTop:16,fontSize:12,color:T.textMuted}}>
            Already have an account?{' '}
            <span onClick={()=>onNavigate('login')} style={{color:T.accent,cursor:'pointer',fontWeight:600}}>Sign in →</span>
          </p>
        </GlassCard>
      </section>

      {/* FOOTER */}
      <footer style={{position:'relative',zIndex:1,borderTop:`1px solid ${T.glassBorder}`,padding:'32px 24px'}}>
        <div style={{maxWidth:1100,margin:'0 auto',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:16}}>
          <Logo/>
          <p style={{fontSize:12,color:T.textMuted,margin:0}}>© 2025 MindFlow AI Studio. Built with ❤️</p>
          <div style={{display:'flex',gap:20}}>
            {['Privacy','Terms','Contact'].map(l=>(
              <a key={l} href="#" style={{fontSize:12,color:T.textMuted,textDecoration:'none'}}>{l}</a>
            ))}
          </div>
        </div>
      </footer>
      <GlobalStyles/>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════════════
   LOGIN PAGE
═══════════════════════════════════════════════════════════════════════════ */
const LoginPage = ({onNavigate, onLogin}) => {
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [errors,   setErrors]   = useState({});
  const [loading,  setLoading]  = useState(false);
  const [success,  setSuccess]  = useState(false);

  const validate = () => {
    const e = {};
    if (!email)                            e.email    = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email))  e.email    = 'Enter a valid email';
    if (!password)                         e.password = 'Password is required';
    else if (password.length < 6)          e.password = 'Minimum 6 characters';
    return e;
  };

  const handleSubmit = async () => {
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setErrors({}); setLoading(true);
    // ── Replace with real API call ──────────────────────────────────────────
    // const res = await axios.post('/api/auth/login', { email, password });
    // onLogin(res.data.user);
    try {
      const res = await axios.post(`${API_BASE}/auth/login`, { email, password });
      setLoading(false); setSuccess(true);
      setTimeout(()=>onLogin({ ...res.data.user, token: res.data.token }), 500);
    } catch (err) {
      const detail = err.response?.data?.detail || 'Could not sign in. Check your email and password.';
      setErrors({ form: detail });
      setLoading(false);
    }
  };

  return (
    <div style={{minHeight:'100vh',background:T.bg,color:T.textPrimary,fontFamily:"'DM Sans',sans-serif",display:'flex',flexDirection:'column'}}>
      <DotGrid/><Orbs/>
      <nav style={{position:'relative',zIndex:10,padding:'20px 32px',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <Logo onClick={()=>onNavigate('landing')}/>
        <span style={{fontSize:13,color:T.textMuted}}>
          No account?{' '}
          <span onClick={()=>onNavigate('signup')} style={{color:T.accent,fontWeight:700,cursor:'pointer'}}>Sign up →</span>
        </span>
      </nav>

      <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',padding:'20px 16px',position:'relative',zIndex:1}}>
        <div style={{width:'100%',maxWidth:420}}>
          <div style={{textAlign:'center',marginBottom:36}}>
            <div style={{width:56,height:56,borderRadius:16,background:GRAD,display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 20px',boxShadow:`0 0 28px ${T.accent}55`}}>
              <GitBranch size={26} color="#fff"/>
            </div>
            <h1 style={{fontSize:28,fontWeight:900,margin:'0 0 8px',letterSpacing:'-0.8px'}}>Welcome back</h1>
            <p style={{fontSize:14,color:T.textSecondary,margin:0}}>Sign in to your MindFlow account</p>
          </div>

          <GlassCard style={{padding:32}}>
            {success ? (
              <div style={{textAlign:'center',padding:'16px 0'}}>
                <div style={{width:52,height:52,borderRadius:'50%',background:'#22d3ee22',border:'2px solid #22d3ee55',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 16px'}}>
                  <Check size={24} color="#22d3ee"/>
                </div>
                <div style={{fontSize:16,fontWeight:700,color:T.textPrimary,marginBottom:6}}>Signed in!</div>
                <div style={{fontSize:13,color:T.textSecondary}}>Redirecting to your canvas…</div>
              </div>
            ) : (
              <div style={{display:'flex',flexDirection:'column',gap:18}}>
                {errors.form && (
                  <div style={{padding:'10px 12px',borderRadius:8,background:'#f43f5e15',border:'1px solid #f43f5e44',color:'#f43f5e',fontSize:12,lineHeight:1.5}}>
                    {errors.form}
                  </div>
                )}
                <GhostBtn fullWidth onClick={()=>setErrors({form:'Google sign-in is not connected yet. Please use email and password.'})}>
                  <GoogleIcon/> Continue with Google
                </GhostBtn>
                <Divider label="OR"/>
                <InputField label="Email address" type="email" placeholder="you@example.com"
                  value={email} onChange={setEmail} error={errors.email} icon={<IconMail/>}/>
                <InputField label="Password" type="password" placeholder="••••••••"
                  value={password} onChange={setPassword} error={errors.password} icon={<IconLock/>}/>
                <div style={{display:'flex',justifyContent:'flex-end'}}>
                  <span style={{fontSize:12,color:T.accent,cursor:'pointer',fontWeight:600}}
                    onClick={()=>alert('Wire up your password-reset API here.')}>
                    Forgot password?
                  </span>
                </div>
                <PrimaryBtn fullWidth loading={loading} onClick={handleSubmit}>
                  Sign in <ArrowRight size={14}/>
                </PrimaryBtn>
              </div>
            )}
          </GlassCard>

          <p style={{textAlign:'center',marginTop:24,fontSize:13,color:T.textMuted}}>
            Don't have an account?{' '}
            <span onClick={()=>onNavigate('signup')} style={{color:T.accent,fontWeight:700,cursor:'pointer'}}>Create one →</span>
          </p>
        </div>
      </div>
      <GlobalStyles/>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════════════
   SIGNUP PAGE
═══════════════════════════════════════════════════════════════════════════ */
const SignupPage = ({onNavigate, onLogin}) => {
  const [name,     setName]     = useState('');
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [confirm,  setConfirm]  = useState('');
  const [errors,   setErrors]   = useState({});
  const [loading,  setLoading]  = useState(false);
  const [success,  setSuccess]  = useState(false);
  const [agreed,   setAgreed]   = useState(false);

  const validate = () => {
    const e = {};
    if (!name.trim())                           e.name     = 'Name is required';
    if (!email)                                 e.email    = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email))       e.email    = 'Enter a valid email';
    if (!password)                              e.password = 'Password is required';
    else if (password.length < 8)               e.password = 'Minimum 8 characters';
    else if (!/[A-Z]/.test(password))           e.password = 'Include at least one uppercase letter';
    if (confirm !== password)                   e.confirm  = 'Passwords do not match';
    if (!agreed)                                e.agree    = 'Please accept the terms';
    return e;
  };

  const strength = (()=>{
    if (!password) return 0;
    let s=0;
    if (password.length>=8)           s++;
    if (/[A-Z]/.test(password))       s++;
    if (/[0-9]/.test(password))       s++;
    if (/[^A-Za-z0-9]/.test(password)) s++;
    return s;
  })();
  const strengthLabel = ['','Weak','Fair','Good','Strong'][strength];
  const strengthColor = ['','#f43f5e','#f97316','#eab308','#22d3ee'][strength];

  const handleSubmit = async () => {
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setErrors({}); setLoading(true);
    // ── Replace with real API call ──────────────────────────────────────────
    // const res = await axios.post('/api/auth/register', { name, email, password });
    // onLogin(res.data.user);
    try {
      const res = await axios.post(`${API_BASE}/auth/signup`, { name, email, password });
      setLoading(false); setSuccess(true);
      setTimeout(()=>onLogin({ ...res.data.user, token: res.data.token }), 500);
    } catch (err) {
      const detail = err.response?.data?.detail || 'Could not create account.';
      setErrors({ form: detail });
      setLoading(false);
    }
  };

  return (
    <div style={{minHeight:'100vh',background:T.bg,color:T.textPrimary,fontFamily:"'DM Sans',sans-serif",display:'flex',flexDirection:'column'}}>
      <DotGrid/><Orbs/>
      <nav style={{position:'relative',zIndex:10,padding:'20px 32px',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <Logo onClick={()=>onNavigate('landing')}/>
        <span style={{fontSize:13,color:T.textMuted}}>
          Have an account?{' '}
          <span onClick={()=>onNavigate('login')} style={{color:T.accent,fontWeight:700,cursor:'pointer'}}>Sign in →</span>
        </span>
      </nav>

      <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',padding:'20px 16px',position:'relative',zIndex:1}}>
        <div style={{width:'100%',maxWidth:440}}>
          <div style={{textAlign:'center',marginBottom:36}}>
            <div style={{width:56,height:56,borderRadius:16,background:GRAD,display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 20px',boxShadow:`0 0 28px ${T.accent}55`}}>
              <Sparkles size={26} color="#fff"/>
            </div>
            <h1 style={{fontSize:28,fontWeight:900,margin:'0 0 8px',letterSpacing:'-0.8px'}}>Create your account</h1>
            <p style={{fontSize:14,color:T.textSecondary,margin:0}}>Start building mindmaps in seconds</p>
          </div>

          <GlassCard style={{padding:32}}>
            {success ? (
              <div style={{textAlign:'center',padding:'16px 0'}}>
                <div style={{width:60,height:60,borderRadius:'50%',background:`${T.accent}22`,border:`2px solid ${T.accent}55`,display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 20px'}}>
                  <Check size={28} color={T.accent}/>
                </div>
                <div style={{fontSize:18,fontWeight:800,color:T.textPrimary,marginBottom:8}}>Account created!</div>
                <div style={{fontSize:13,color:T.textSecondary}}>Welcome to MindFlow. Taking you to your canvas…</div>
              </div>
            ) : (
              <div style={{display:'flex',flexDirection:'column',gap:16}}>
                {errors.form && (
                  <div style={{padding:'10px 12px',borderRadius:8,background:'#f43f5e15',border:'1px solid #f43f5e44',color:'#f43f5e',fontSize:12,lineHeight:1.5}}>
                    {errors.form}
                  </div>
                )}
                <GhostBtn fullWidth onClick={()=>setErrors({form:'Google sign-in is not connected yet. Please use email and password.'})}>
                  <GoogleIcon/> Continue with Google
                </GhostBtn>
                <Divider label="OR"/>
                <InputField label="Full name" placeholder="Ada Lovelace"
                  value={name} onChange={setName} error={errors.name} icon={<IconUser/>}/>
                <InputField label="Email address" type="email" placeholder="you@example.com"
                  value={email} onChange={setEmail} error={errors.email} icon={<IconMail/>}/>
                <InputField label="Password" type="password" placeholder="Min. 8 chars, 1 uppercase"
                  value={password} onChange={setPassword} error={errors.password} icon={<IconLock/>}/>

                {password && (
                  <div>
                    <div style={{display:'flex',gap:4,marginBottom:4}}>
                      {[1,2,3,4].map(i=>(
                        <div key={i} style={{flex:1,height:3,borderRadius:2,background:i<=strength?strengthColor:T.glassBorder,transition:'background .3s'}}/>
                      ))}
                    </div>
                    <div style={{fontSize:11,color:strengthColor,fontWeight:600}}>{strengthLabel}</div>
                  </div>
                )}

                <InputField label="Confirm password" type="password" placeholder="Repeat your password"
                  value={confirm} onChange={setConfirm} error={errors.confirm} icon={<IconCheckCircle/>}/>

                {/* Terms */}
                <div>
                  <label style={{display:'flex',alignItems:'flex-start',gap:10,cursor:'pointer'}}>
                    <div onClick={()=>setAgreed(a=>!a)}
                      style={{width:18,height:18,borderRadius:5,flexShrink:0,marginTop:1,cursor:'pointer',
                        border:`2px solid ${errors.agree?'#f43f5e':agreed?T.accent:T.glassBorderHover}`,
                        background:agreed?T.accent:'transparent',
                        display:'flex',alignItems:'center',justifyContent:'center',transition:'all .2s'}}>
                      {agreed && <Check size={11} color="#fff" strokeWidth={3}/>}
                    </div>
                    <span style={{fontSize:12,color:T.textSecondary,lineHeight:1.5}}>
                      I agree to the <span style={{color:T.accent}}>Terms of Service</span> and <span style={{color:T.accent}}>Privacy Policy</span>
                    </span>
                  </label>
                  {errors.agree && <div style={{fontSize:11,color:'#f43f5e',marginTop:4,marginLeft:28}}>{errors.agree}</div>}
                </div>

                <PrimaryBtn fullWidth loading={loading} onClick={handleSubmit} style={{marginTop:4}}>
                  Create account <ArrowRight size={14}/>
                </PrimaryBtn>

                <div style={{display:'flex',justifyContent:'center',flexWrap:'wrap',gap:'4px 16px',paddingTop:4}}>
                  {['Free forever','No credit card','Cancel anytime'].map(t=>(
                    <div key={t} style={{display:'flex',alignItems:'center',gap:4,fontSize:11,color:T.textMuted}}>
                      <Check size={10} color={T.accentCyan}/> {t}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </GlassCard>

          <p style={{textAlign:'center',marginTop:24,fontSize:13,color:T.textMuted}}>
            Already have an account?{' '}
            <span onClick={()=>onNavigate('login')} style={{color:T.accent,fontWeight:700,cursor:'pointer'}}>Sign in →</span>
          </p>
        </div>
      </div>
      <GlobalStyles/>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════════════════
   ROOT EXPORT
═══════════════════════════════════════════════════════════════════════════ */
export default function AuthPages({onLogin}) {
  const [page, setPage] = useState('landing');

  const navigate = (to) => {
    setPage(to);
    window.scrollTo({top:0,behavior:'smooth'});
  };

  if (page==='login')  return <LoginPage  onNavigate={navigate} onLogin={onLogin}/>;
  if (page==='signup') return <SignupPage onNavigate={navigate} onLogin={onLogin}/>;
  return <LandingPage onNavigate={navigate}/>;
}
