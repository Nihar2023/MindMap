import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  ReactFlow, Background, Controls, MiniMap,
  applyEdgeChanges, applyNodeChanges, addEdge,
  useReactFlow, ReactFlowProvider,
  MarkerType, Handle, Position, Panel,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import axios from 'axios';
import * as dagreLib from 'dagre';
import {
  Trash2, Download, Edit3, Sparkles, Plus, GitBranch,
  Moon, Sun, Mic, MicOff, Upload, ChevronLeft, ChevronRight,
  RotateCcw, History, FileAudio, X, Loader, FileText, RefreshCw,
  UserCircle, Camera, Save, Eye, EyeOff, Shield,
} from 'lucide-react';

const dagre = dagreLib.default ?? dagreLib;
const API_BASE = 'http://localhost:8000';

/* ── CONSTANTS ── */
const LEVEL_COLORS = ['#f97316','#6366f1','#22d3ee','#a3e635','#f43f5e','#8b5cf6','#14b8a6','#eab308'];
const NODE_W = 180;
const NODE_H = 56;
const MAX_RENDER_NODES = 16;
const COMPACT_NODE_THRESHOLD = 12;

function limitHierarchicalNodes(nodes, maxNodes = MAX_RENDER_NODES) {
  if (!Array.isArray(nodes) || nodes.length <= maxNodes) return nodes || [];
  const byParent = new Map();
  const byId = new Map();
  nodes.forEach((node) => {
    const id = node.id?.toString();
    const parentId = node.parentId == null ? null : node.parentId.toString();
    byId.set(id, { ...node, id });
    const key = parentId || '__root__';
    byParent.set(key, [...(byParent.get(key) || []), id]);
  });
  const rootId = (byParent.get('__root__') || [nodes[0]?.id?.toString()]).filter(Boolean)[0];
  if (!rootId) return nodes.slice(0, maxNodes);
  const kept = [];
  const queue = [rootId];
  const seen = new Set();
  while (queue.length && kept.length < maxNodes) {
    const id = queue.shift();
    if (!id || seen.has(id)) continue;
    const node = byId.get(id);
    if (!node) continue;
    seen.add(id);
    kept.push(node);
    (byParent.get(id) || []).slice(0, 4).forEach((childId) => queue.push(childId));
  }
  return kept;
}

/* ── DAGRE LAYOUT ── */
function applyDagreLayout(nodes, edges) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', ranksep: 90, nodesep: 60 });
  nodes.forEach((n) => g.setNode(n.id, { width: NODE_W, height: NODE_H }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);
  return nodes.map((n) => {
    const pos = g.node(n.id);
    return { ...n, position: { x: pos.x - NODE_W / 2, y: pos.y - NODE_H / 2 } };
  });
}

/* ── SVG EXPORT ── */
function exportSVG(nodes, edges) {
  if (!nodes.length) return;
  const pad = 60;
  const xs = nodes.map((n) => n.position.x);
  const ys = nodes.map((n) => n.position.y);
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) + NODE_W + pad - minX;
  const h = Math.max(...ys) + NODE_H + pad - minY;

  const edgeLines = edges.map((e) => {
    const src = nodes.find((n) => n.id === e.source);
    const tgt = nodes.find((n) => n.id === e.target);
    if (!src || !tgt) return '';
    const x1 = src.position.x + NODE_W / 2 - minX, y1 = src.position.y + NODE_H - minY;
    const x2 = tgt.position.x + NODE_W / 2 - minX, y2 = tgt.position.y - minY;
    return `<path d="M${x1},${y1} C${x1},${(y1+y2)/2} ${x2},${(y1+y2)/2} ${x2},${y2}" stroke="${e.style?.stroke||'#6366f1'}" stroke-width="2" fill="none" marker-end="url(#arr)"/>`;
  }).join('\n');

  const rects = nodes.map((n) => {
    const x = n.position.x - minX, y = n.position.y - minY;
    const color = n.data.color || '#6366f1';
    const label = (n.data.label || '').replace(/&/g,'&amp;').replace(/</g,'&lt;');
    return `<g><rect x="${x}" y="${y}" width="${NODE_W}" height="${NODE_H}" rx="10" fill="#1e293b" stroke="${color}" stroke-width="2"/>
<text x="${x+NODE_W/2}" y="${y+NODE_H/2+5}" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="${n.data.level===0?15:12}" font-weight="${n.data.level===0?700:500}">${label}</text></g>`;
  }).join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><marker id="arr" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z" fill="#6366f1"/></marker></defs>
<rect width="${w}" height="${h}" fill="#0a0e1a"/>${edgeLines}${rects}</svg>`;

  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })),
    download: 'mindmap.svg',
  });
  a.click();
}

/* ══════════════════════════════════════════════
   CONTEXT MENU
══════════════════════════════════════════════ */
const ContextMenu = ({ x, y, nodeData, onClose, onAddChild, onEdit, onDelete, onAddSibling, onDescribe, isRoot }) => {
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [onClose]);

  const item = (icon, label, color, action, disabled) => (
    <button
      key={label}
      disabled={disabled}
      onClick={() => { action(); onClose(); }}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%',
        padding: '8px 14px', border: 'none', background: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        color: disabled ? '#475569' : color, fontSize: 13,
        fontFamily: 'inherit', fontWeight: 500,
        borderRadius: 6, transition: 'background 0.1s', textAlign: 'left',
      }}
      onMouseEnter={(e) => { if (!disabled) e.currentTarget.style.background = color + '18'; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
    >
      {icon} {label}
    </button>
  );

  return (
    <div ref={ref} style={{
      position: 'fixed', left: x, top: y, zIndex: 9999,
      background: 'var(--sidebar-bg)', border: '1px solid var(--glass-border)',
      borderRadius: 12, padding: '6px', minWidth: 190,
      boxShadow: '0 8px 32px rgba(0,0,0,0.5)', backdropFilter: 'blur(20px)',
      fontFamily: "'DM Sans', sans-serif",
    }}>
      <div style={{ padding: '4px 14px 6px', fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, letterSpacing: 0.5 }}>
        {nodeData?.label?.slice(0, 24)}
      </div>
      <div style={{ height: 1, background: 'var(--glass-border)', margin: '4px 0' }} />
      {item(<Edit3 size={14}/>, 'Rename node',          'var(--text-primary)', onEdit,       false)}
      {item(<FileText size={14}/>, 'View description',  '#8b5cf6',            onDescribe,   false)}
      {item(<Plus  size={14}/>, 'Add child node',        '#22d3ee',            onAddChild,   false)}
      {item(<Plus  size={14}/>, 'Add sibling node',      '#a3e635',            onAddSibling, isRoot)}
      <div style={{ height: 1, background: 'var(--glass-border)', margin: '4px 0' }} />
      {item(<Trash2 size={14}/>, 'Delete (+ children)', '#f43f5e',            onDelete,     isRoot)}
    </div>
  );
};

/* ══════════════════════════════════════════════
   CUSTOM MINDMAP NODE
══════════════════════════════════════════════ */
const MindMapNodeBase = ({ id, data, selected }) => {
  const color  = data.color || '#6366f1';
  const isRoot = !data.parentId && data.level === 0;
  const compact = data.compact;

  return (
    <div
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); data.onContextMenu?.(e, id); }}
      style={{
        padding: compact ? (isRoot ? '9px 14px' : '7px 12px') : (isRoot ? '13px 20px' : '9px 16px'),
        borderRadius: 12, fontSize: isRoot ? 15 : 13,
        fontWeight: isRoot ? 700 : 500,
        border: compact ? `1px solid ${selected ? '#fff' : color}` : `2px solid ${selected ? '#fff' : color}`,
        background: 'var(--node-bg)', color: 'var(--node-text)',
        boxShadow: selected ? `0 0 0 3px ${color}55` : 'none',
        minWidth: compact ? 138 : NODE_W, maxWidth: compact ? 180 : 240, textAlign: 'center',
        cursor: 'grab', fontFamily: "'DM Sans', sans-serif",
        backdropFilter: 'none', transition: selected ? 'box-shadow 0.12s, border-color 0.12s' : 'none',
        willChange: 'transform',
        userSelect: 'none', position: 'relative',
      }}
    >
      {(!compact || selected) && (
        <Handle type="target" position={Position.Top}
          style={{ background: color, width: 8, height: 8, border: '2px solid var(--node-bg)', opacity: 0.85 }} />
      )}

      {data.editing ? (
        <input
          autoFocus
          defaultValue={data.label}
          onBlur={(e)    => data.onLabelCommit?.(id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter')  data.onLabelCommit?.(id, e.target.value);
            if (e.key === 'Escape') data.onLabelCommit?.(id, data.label);
          }}
          style={{
            background: 'transparent', border: 'none', outline: 'none',
            color: 'inherit', fontSize: 'inherit', fontWeight: 'inherit',
            width: '100%', textAlign: 'center', fontFamily: 'inherit',
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <div style={{ lineHeight: 1.35, wordBreak: 'break-word' }}>{data.label}</div>
      )}

      {selected && !compact && !data.editing && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginTop: 7 }}>
          <button title="Add child"  onClick={(e) => { e.stopPropagation(); data.onAddChild?.(id); }}  style={quickBtn(color)}>       <Plus   size={10}/></button>
          <button title="View description" onClick={(e) => { e.stopPropagation(); data.onDescribe?.(id); }} style={quickBtn('#8b5cf6')}> <FileText size={10}/></button>
          <button title="Rename"     onClick={(e) => { e.stopPropagation(); data.onStartEdit?.(id); }} style={quickBtn('#22d3ee')}>    <Edit3  size={10}/></button>
          {!isRoot && (
            <button title="Delete"   onClick={(e) => { e.stopPropagation(); data.onDelete?.(id); }}    style={quickBtn('#f43f5e')}>    <Trash2 size={10}/></button>
          )}
        </div>
      )}

      {(!compact || selected) && (
        <Handle type="source" position={Position.Bottom}
          style={{ background: color, width: 8, height: 8, border: '2px solid var(--node-bg)', opacity: 0.85 }} />
      )}
    </div>
  );
};

const MindMapNode = React.memo(MindMapNodeBase, (prev, next) => (
  prev.selected === next.selected &&
  prev.data.label === next.data.label &&
  prev.data.editing === next.data.editing &&
  prev.data.color === next.data.color &&
  prev.data.level === next.data.level &&
  prev.data.parentId === next.data.parentId &&
  prev.data.compact === next.data.compact
));

const quickBtn = (color) => ({
  background: `${color}20`, border: `1px solid ${color}55`,
  borderRadius: 5, padding: '2px 7px', cursor: 'pointer', color,
  display: 'flex', alignItems: 'center', transition: 'none',
});

const nodeTypes = { mindMapNode: MindMapNode };

/* ── HISTORY ITEM ── */
const HistoryItem = ({ item, onRestore, onDelete }) => (
  <div style={{ background:'var(--glass-bg)', border:'1px solid var(--glass-border)', borderRadius:10, padding:'10px 12px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
    <div style={{ flex:1, overflow:'hidden' }}>
      <div style={{ fontSize:12, fontWeight:600, color:'var(--text-primary)', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.label}</div>
      <div style={{ fontSize:11, color:'var(--text-muted)' }}>{item.date}</div>
    </div>
    <div style={{ display:'flex', gap:4 }}>
      <button onClick={() => onRestore(item)} style={btnSmall('#6366f1')}><RotateCcw size={12}/></button>
      <button onClick={() => onDelete(item.id)} style={btnSmall('#f43f5e')}><X size={12}/></button>
    </div>
  </div>
);

const DescriptionModal = ({ state, onClose, onRegenerate }) => {
  if (!state?.open) return null;
  return (
    <div
      onMouseDown={onClose}
      style={{ position:'fixed', inset:0, zIndex:10000, background:'rgba(2,6,23,0.62)', display:'flex', alignItems:'center', justifyContent:'center', padding:20, backdropFilter:'blur(6px)' }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width:'min(560px, 100%)', maxHeight:'80vh', overflow:'auto', borderRadius:12, background:'var(--sidebar-bg)', border:'1px solid var(--glass-border)', boxShadow:'0 24px 80px rgba(0,0,0,0.45)', padding:18 }}
      >
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:16, marginBottom:12 }}>
          <div>
            <div style={{ fontSize:11, color:'var(--text-muted)', fontWeight:700, letterSpacing:0.8, textTransform:'uppercase' }}>Node description</div>
            <div style={{ fontSize:18, color:'var(--text-primary)', fontWeight:800, marginTop:3 }}>{state.label}</div>
          </div>
          <button onClick={onClose} title="Close" style={{ ...btnSmall('#94a3b8'), padding:7 }}><X size={15}/></button>
        </div>

        {state.loading && (
          <div style={{ display:'flex', alignItems:'center', gap:10, color:'var(--text-secondary)', fontSize:13, padding:'18px 0' }}>
            <Loader size={16} style={{ animation:'spin 1s linear infinite' }}/> Generating explanation...
          </div>
        )}
        {state.error && (
          <div style={{ padding:12, borderRadius:8, background:'#f43f5e15', border:'1px solid #f43f5e33', color:'#f43f5e', fontSize:13, lineHeight:1.5 }}>
            {state.error}
          </div>
        )}
        {!state.loading && !state.error && (
          <div style={{ color:'var(--text-secondary)', fontSize:14, lineHeight:1.7, whiteSpace:'pre-wrap' }}>
            {state.description}
          </div>
        )}

        <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:18 }}>
          <button onClick={onRegenerate} disabled={state.loading} style={{ ...toolBtn, opacity:state.loading?0.5:1 }}>
            <RefreshCw size={13}/> Regenerate
          </button>
        </div>
      </div>
    </div>
  );
};

const btnSmall = (c) => ({ background:`${c}22`, border:`1px solid ${c}55`, borderRadius:6, padding:'4px 6px', cursor:'pointer', color:c });
const toolBtn  = { display:'flex', alignItems:'center', gap:6, padding:'8px 12px', borderRadius:8, background:'var(--glass-bg)', border:'1px solid var(--glass-border)', color:'var(--text-secondary)', cursor:'pointer', fontSize:12, fontWeight:600, fontFamily:"'DM Sans',sans-serif" };
const inputBase = {
  width:'100%', padding:'10px 12px', borderRadius:10,
  border:'1px solid var(--glass-border)', background:'var(--input-bg)',
  color:'var(--text-primary)', fontSize:13, outline:'none',
  fontFamily:"'DM Sans',sans-serif", transition:'border-color .2s, box-shadow .2s',
};

const Field = ({ label, error, children }) => (
  <label style={{ display:'flex', flexDirection:'column', gap:6, fontSize:12, color:'var(--text-secondary)', fontWeight:700 }}>
    {label}
    {children}
    {error && <span style={{ color:'#f43f5e', fontSize:11, fontWeight:600 }}>{error}</span>}
  </label>
);

const PasswordField = ({ value, onChange, placeholder, error }) => {
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <Field label={placeholder} error={error}>
      <div style={{ position:'relative' }}>
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          style={{ ...inputBase, paddingRight:42, borderColor: error ? '#f43f5e88' : focused ? '#6366f188' : 'var(--glass-border)', boxShadow: focused ? '0 0 0 3px #6366f122' : 'none' }}
        />
        <button
          type="button"
          aria-label={show ? 'Hide password' : 'Show password'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShow((s) => !s)}
          style={{
            position:'absolute', right:8, top:'50%', transform:'translateY(-50%)',
            width:28, height:28, display:'flex', alignItems:'center', justifyContent:'center',
            border:'none', borderRadius:7, background:focused ? '#6366f118' : 'transparent',
            color:focused ? '#6366f1' : 'var(--text-muted)', cursor:'pointer', padding:0,
          }}
        >
          {show ? <EyeOff size={15}/> : <Eye size={15}/>}
        </button>
      </div>
    </Field>
  );
};

const Toast = ({ toast, onClose }) => {
  if (!toast) return null;
  const good = toast.type === 'success';
  return (
    <div style={{
      position:'fixed', right:18, top:18, zIndex:20000, maxWidth:340,
      padding:'12px 14px', borderRadius:10,
      background:good ? '#22d3ee22' : '#f43f5e22',
      border:`1px solid ${good ? '#22d3ee66' : '#f43f5e66'}`,
      color:good ? '#67e8f9' : '#fb7185', boxShadow:'0 16px 48px rgba(0,0,0,.35)',
      display:'flex', alignItems:'flex-start', gap:10, fontSize:13, fontWeight:700,
    }}>
      <span style={{ flex:1, lineHeight:1.45 }}>{toast.message}</span>
      <button onClick={onClose} style={{ ...btnSmall(good ? '#22d3ee' : '#f43f5e'), padding:3 }}><X size={12}/></button>
    </div>
  );
};

const ConfirmDialog = ({ state, onCancel }) => {
  if (!state?.open) return null;
  return (
    <div onMouseDown={onCancel} style={{ position:'fixed', inset:0, zIndex:19000, background:'rgba(2,6,23,.62)', display:'flex', alignItems:'center', justifyContent:'center', padding:18, backdropFilter:'blur(6px)' }}>
      <div onMouseDown={(e) => e.stopPropagation()} style={{ width:'min(380px,100%)', borderRadius:12, background:'var(--sidebar-bg)', border:'1px solid var(--glass-border)', boxShadow:'0 24px 80px rgba(0,0,0,.45)', padding:18 }}>
        <div style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
          <div style={{ width:36, height:36, borderRadius:10, background:'#f43f5e18', color:'#f43f5e', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}><Trash2 size={17}/></div>
          <div>
            <div style={{ color:'var(--text-primary)', fontSize:16, fontWeight:800 }}>{state.title}</div>
            <div style={{ color:'var(--text-secondary)', fontSize:13, lineHeight:1.55, marginTop:6 }}>{state.body}</div>
          </div>
        </div>
        <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:18 }}>
          <button onClick={onCancel} style={toolBtn}>Cancel</button>
          <button onClick={state.onConfirm} style={{ ...toolBtn, background:'#f43f5e', borderColor:'#f43f5e', color:'#fff' }}>{state.confirmText || 'Confirm'}</button>
        </div>
      </div>
    </div>
  );
};

const AVATAR_PRESETS = ['#6366f1', '#22d3ee', '#f97316', '#14b8a6', '#8b5cf6', '#f43f5e'];
const avatarDataUrl = (name, color) => {
  const initials = (name || 'U').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'U';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="72" fill="${color}"/><text x="72" y="82" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-size="46" font-weight="700">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
};

const ProfileModal = ({ open, user, onClose, onSave }) => {
  const [form, setForm] = useState({ name:'', email:'', avatarUrl:'', currentPassword:'', newPassword:'' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (open) {
      setForm({ name:user?.name || '', email:user?.email || '', avatarUrl:user?.avatarUrl || '', currentPassword:'', newPassword:'' });
      setErrors({});
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const pickFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setErrors((e) => ({ ...e, avatarUrl:'Please choose an image file' })); return; }
    const reader = new FileReader();
    reader.onload = () => set('avatarUrl', reader.result);
    reader.readAsDataURL(file);
  };

  const submit = async () => {
    const nextErrors = {};
    if (!form.name.trim()) nextErrors.name = 'Username is required';
    if (!/\S+@\S+\.\S+/.test(form.email)) nextErrors.email = 'Enter a valid email';
    if (form.newPassword && form.newPassword.length < 8) nextErrors.newPassword = 'Use at least 8 characters';
    if (form.newPassword && !form.currentPassword) nextErrors.currentPassword = 'Current password is required';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await onSave({
        name: form.name.trim(),
        email: form.email.trim(),
        avatarUrl: form.avatarUrl,
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      onClose();
    } catch (err) {
      setErrors({ form: err.message || 'Could not save profile' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div onMouseDown={onClose} style={{ position:'fixed', inset:0, zIndex:18000, background:'rgba(2,6,23,.62)', display:'flex', alignItems:'center', justifyContent:'center', padding:18, backdropFilter:'blur(6px)' }}>
      <div onMouseDown={(e) => e.stopPropagation()} style={{ width:'min(540px,100%)', maxHeight:'88vh', overflow:'auto', borderRadius:12, background:'var(--sidebar-bg)', border:'1px solid var(--glass-border)', boxShadow:'0 24px 80px rgba(0,0,0,.45)', padding:20 }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:16, marginBottom:18 }}>
          <div>
            <div style={{ display:'flex', alignItems:'center', gap:8, color:'var(--text-primary)', fontSize:18, fontWeight:900 }}><Shield size={18}/> Profile settings</div>
            <div style={{ color:'var(--text-muted)', fontSize:12, marginTop:4 }}>Update your account details and password.</div>
          </div>
          <button onClick={onClose} title="Close" style={{ ...btnSmall('#94a3b8'), padding:7 }}><X size={15}/></button>
        </div>

        {errors.form && <div style={{ padding:10, borderRadius:8, background:'#f43f5e15', border:'1px solid #f43f5e44', color:'#f43f5e', fontSize:12, marginBottom:14 }}>{errors.form}</div>}

        <div style={{ display:'flex', gap:16, alignItems:'center', marginBottom:16, flexWrap:'wrap' }}>
          <button onClick={() => fileRef.current?.click()} style={{ width:72, height:72, borderRadius:'50%', border:'2px solid #6366f1', background:'var(--glass-bg)', color:'#fff', overflow:'hidden', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', position:'relative' }}>
            {form.avatarUrl ? <img src={form.avatarUrl} alt="Profile avatar" style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <UserCircle size={44} color="var(--text-secondary)"/>}
            <span style={{ position:'absolute', right:0, bottom:0, width:24, height:24, borderRadius:'50%', background:'#6366f1', display:'flex', alignItems:'center', justifyContent:'center' }}><Camera size={13}/></span>
          </button>
          <div style={{ flex:1, minWidth:220 }}>
            <div style={{ color:'var(--text-primary)', fontWeight:800, fontSize:14 }}>Profile picture</div>
            <div style={{ color:'var(--text-muted)', fontSize:12, marginTop:4 }}>Upload an image or keep the initials avatar.</div>
            <div style={{ display:'flex', gap:6, marginTop:10, flexWrap:'wrap' }}>
              {AVATAR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  title="Use preset avatar"
                  onClick={() => set('avatarUrl', avatarDataUrl(form.name, color))}
                  style={{
                    width:26, height:26, borderRadius:'50%', border:'2px solid var(--glass-border)',
                    background:color, cursor:'pointer', color:'#fff', fontSize:10, fontWeight:800,
                  }}
                >
                  {(form.name || 'U').trim()[0]?.toUpperCase() || 'U'}
                </button>
              ))}
            </div>
            {errors.avatarUrl && <div style={{ color:'#f43f5e', fontSize:11, marginTop:5 }}>{errors.avatarUrl}</div>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" onChange={(e) => pickFile(e.target.files?.[0])} style={{ display:'none' }}/>
        </div>

        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))', gap:12 }}>
          <Field label="Edit Username" error={errors.name}>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} style={{ ...inputBase, borderColor:errors.name ? '#f43f5e88' : 'var(--glass-border)' }}/>
          </Field>
          <Field label="Edit Email" error={errors.email}>
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} style={{ ...inputBase, borderColor:errors.email ? '#f43f5e88' : 'var(--glass-border)' }}/>
          </Field>
          <PasswordField placeholder="Current password" value={form.currentPassword} onChange={(v) => set('currentPassword', v)} error={errors.currentPassword}/>
          <PasswordField placeholder="New password" value={form.newPassword} onChange={(v) => set('newPassword', v)} error={errors.newPassword}/>
        </div>

        <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:20 }}>
          <button onClick={onClose} style={toolBtn}>Cancel</button>
          <button onClick={submit} disabled={saving} style={{ ...toolBtn, background:'linear-gradient(135deg,#6366f1,#8b5cf6)', borderColor:'transparent', color:'#fff', opacity:saving?0.65:1 }}>
            {saving ? <><Loader size={13} style={{ animation:'spin 1s linear infinite' }}/> Saving...</> : <><Save size={13}/> Save Changes</>}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ══════════════════════════════════════════════
   MAIN CANVAS
   FIX 1 — accepts onLogout & user props
══════════════════════════════════════════════ */
const MindmapCanvas = ({ onLogout, user, onUserUpdate }) => {
  const [nodes,        setNodes]        = useState([]);
  const [edges,        setEdges]        = useState([]);
  const [inputText,    setInputText]    = useState('');
  const [loading,      setLoading]      = useState(false);
  const [theme,        setTheme]        = useState(() => localStorage.getItem('mf-theme') || 'dark');
  const [sidebarOpen,  setSidebarOpen]  = useState(true);
  const [sidebarTab,   setSidebarTab]   = useState('generate');
  const [history,      setHistory]      = useState(() => JSON.parse(localStorage.getItem('mf-history') || '[]'));
  const [recording,    setRecording]    = useState(false);
  const [recSeconds,   setRecSeconds]   = useState(0);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError,  setUploadError]  = useState('');
  const [undoStack,    setUndoStack]    = useState([]);
  const [redoStack,    setRedoStack]    = useState([]);
  const [contextMenu,  setContextMenu]  = useState(null);
  const [descriptionModal, setDescriptionModal] = useState({ open:false });
  const [descriptionCache, setDescriptionCache] = useState({});
  const [currentMindmapId, setCurrentMindmapId] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirmState, setConfirmState] = useState({ open:false });
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 720);

  const recognitionRef    = useRef(null);
  const mediaRecorderRef  = useRef(null);
  const audioChunksRef    = useRef([]);
  const liveTranscriptRef = useRef('');
  const timerRef          = useRef(null);
  const fileInputRef      = useRef(null);
  const reactFlowWrapper  = useRef(null);
  const nodesRef          = useRef([]);
  const edgesRef          = useRef([]);
  const descriptionCacheRef = useRef({});
  const currentMindmapIdRef = useRef(null);
  const toastTimerRef = useRef(null);
  const persistGraphTimerRef = useRef(null);
  const draggingRef = useRef(false);

  const { fitView, screenToFlowPosition, getEdges } = useReactFlow();
  const authHeaders = useCallback(() => user?.token ? { Authorization: `Bearer ${user.token}` } : {}, [user?.token]);

  const showToast = useCallback((type, message) => {
    clearTimeout(toastTimerRef.current);
    setToast({ type, message });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const askConfirm = useCallback((config) => {
    setConfirmState({ open:true, ...config });
  }, []);

  const closeConfirm = useCallback(() => setConfirmState({ open:false }), []);

  const cleanGraphForStorage = useCallback((graphNodes, graphEdges) => ({
    nodes: graphNodes.map((node) => ({
      ...node,
      selected: false,
      dragging: false,
      data: {
        label: node.data?.label,
        level: node.data?.level,
          color: node.data?.color,
          parentId: node.data?.parentId,
          compact: node.data?.compact,
          editing: false,
        },
      })),
    edges: graphEdges,
  }), []);

  const persistGraph = useCallback((graphNodes = nodesRef.current, graphEdges = edgesRef.current) => {
    if (!graphNodes.length) return;
    localStorage.setItem('mf-graph', JSON.stringify(cleanGraphForStorage(graphNodes, graphEdges)));
  }, [cleanGraphForStorage]);

  useEffect(() => { nodesRef.current = nodes; }, [nodes]);
  useEffect(() => { edgesRef.current = edges; }, [edges]);
  useEffect(() => { descriptionCacheRef.current = descriptionCache; }, [descriptionCache]);
  useEffect(() => { currentMindmapIdRef.current = currentMindmapId; }, [currentMindmapId]);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 720);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /* ── undo / redo ── */
  const snapshot = useCallback(() => {
    setUndoStack((s) => [...s.slice(-30), { nodes, edges }]);
    setRedoStack([]);
  }, [nodes, edges]);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (!stack.length) return stack;
      const prev = stack[stack.length - 1];
      setRedoStack((r) => [...r, { nodes, edges }]);
      setNodes(prev.nodes);
      setEdges(prev.edges);
      return stack.slice(0, -1);
    });
  }, [nodes, edges]);

  const redo = useCallback(() => {
    setRedoStack((stack) => {
      if (!stack.length) return stack;
      const next = stack[stack.length - 1];
      setUndoStack((u) => [...u, { nodes, edges }]);
      setNodes(next.nodes);
      setEdges(next.edges);
      return stack.slice(0, -1);
    });
  }, [nodes, edges]);

  /* ── persist theme ── */
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('mf-theme', theme);
  }, [theme]);

  /* ── persist graph ── */
  useEffect(() => {
    clearTimeout(persistGraphTimerRef.current);
    if (draggingRef.current) return undefined;
    if (!nodes.length) return undefined;
    persistGraphTimerRef.current = setTimeout(() => {
      persistGraph(nodes, edges);
    }, 650);
    return () => clearTimeout(persistGraphTimerRef.current);
  }, [nodes, edges, persistGraph]);

  /* ── restore on mount ── */
  useEffect(() => {
    const saved = localStorage.getItem('mf-graph');
    if (saved) {
      try {
        const { nodes: n, edges: e } = JSON.parse(saved);
        const compact = n.length > COMPACT_NODE_THRESHOLD;
        setNodes(n.map((node) => injectCallbacks({ ...node, data: { ...node.data, compact } })));
        setEdges(e);
        setTimeout(() => fitView({ padding: 0.2 }), 100);
      } catch (_) {}
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── close context menu on click ── */
  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  /* ── keyboard shortcuts ── */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setContextMenu(null);
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  /* ══ NODE OPERATIONS ══ */

  const makeEdge = (sourceId, targetId, color) => ({
    id: `e${sourceId}-${targetId}`,
    source: sourceId, target: targetId,
    animated: false,
    type: 'smoothstep',
    style: { stroke: color, strokeWidth: 2.5 },
    markerEnd: { type: MarkerType.ArrowClosed, color },
  });

  const addChildToNode = useCallback((parentId) => {
    snapshot();
    setNodes((nds) => {
      const parent  = nds.find((n) => n.id === parentId);
      const level   = (parent?.data.level || 0) + 1;
      const color   = LEVEL_COLORS[level % LEVEL_COLORS.length];
      const childId = `n-${Date.now()}`;
      const newNode = {
        id: childId, type: 'mindMapNode',
        data: buildData({ label: 'New Node', level, color, parentId, editing: true }, childId),
        position: {
          x: (parent?.position.x || 300) + (Math.random() * 60 - 30),
          y: (parent?.position.y || 200) + 120,
        },
        draggable: true,
      };
      setEdges((eds) => [...eds, makeEdge(parentId, childId, color)]);
      return [...nds.map((n) => ({ ...n, data: { ...n.data, editing: false } })), newNode];
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const addSiblingToNode = useCallback((nodeId) => {
    snapshot();
    setNodes((nds) => {
      const node  = nds.find((n) => n.id === nodeId);
      if (!node) return nds;
      const level = node.data.level || 0;
      const color = LEVEL_COLORS[level % LEVEL_COLORS.length];
      const sibId = `n-${Date.now()}`;
      const newNode = {
        id: sibId, type: 'mindMapNode',
        data: buildData({ label: 'New Node', level, color, parentId: node.data.parentId, editing: true }, sibId),
        position: { x: node.position.x + NODE_W + 40, y: node.position.y },
        draggable: true,
      };
      if (node.data.parentId) {
        setEdges((eds) => [...eds, makeEdge(node.data.parentId, sibId, color)]);
      }
      return [...nds.map((n) => ({ ...n, data: { ...n.data, editing: false } })), newNode];
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const performDeleteNode = useCallback((nodeId) => {
    snapshot();
    setNodes((nds) => {
      const allEdges = getEdges();
      const toDelete = new Set();
      const queue    = [nodeId];
      while (queue.length) {
        const cur = queue.pop();
        toDelete.add(cur);
        allEdges.filter((e) => e.source === cur).forEach((e) => queue.push(e.target));
      }
      setEdges((eds) => eds.filter((e) => !toDelete.has(e.source) && !toDelete.has(e.target)));
      return nds.filter((n) => !toDelete.has(n.id));
    });
  }, [getEdges, snapshot]);

  const deleteNode = useCallback((nodeId) => {
    askConfirm({
      title:'Delete node?',
      body:'This will remove the selected node and all of its child nodes from the canvas.',
      confirmText:'Delete',
      onConfirm:() => {
        closeConfirm();
        performDeleteNode(nodeId);
        showToast('success', 'Node deleted');
      },
    });
  }, [askConfirm, closeConfirm, performDeleteNode, showToast]);

  const startEditNode = useCallback((nodeId) => {
    setNodes((nds) => nds.map((n) => ({ ...n, data: { ...n.data, editing: n.id === nodeId } })));
  }, []);

  const commitLabel = useCallback((nodeId, newLabel) => {
    snapshot();
    setNodes((nds) => nds.map((n) =>
      n.id === nodeId
        ? { ...n, data: { ...n.data, label: newLabel || n.data.label, editing: false } }
        : n
    ));
  }, [snapshot]);

  const buildNodeContext = useCallback((nodeId) => {
    const nodeMap = new Map(nodesRef.current.map((n) => [n.id, n]));
    const selected = nodeMap.get(nodeId);
    if (!selected) return '';

    const ancestors = [];
    let current = selected;
    while (current?.data?.parentId) {
      const parent = nodeMap.get(current.data.parentId?.toString());
      if (!parent) break;
      ancestors.unshift(parent.data.label);
      current = parent;
    }

    const children = edgesRef.current
      .filter((e) => e.source === nodeId)
      .map((e) => nodeMap.get(e.target)?.data?.label)
      .filter(Boolean);

    return [
      ancestors.length ? `Path: ${ancestors.join(' > ')} > ${selected.data.label}` : `Root/Topic: ${selected.data.label}`,
      children.length ? `Direct child concepts: ${children.join(', ')}` : 'Direct child concepts: none',
    ].join('\n');
  }, []);

  const describeNode = useCallback(async (nodeId, force = false) => {
    const node = nodesRef.current.find((n) => n.id === nodeId);
    if (!node) return;

    const context = buildNodeContext(nodeId);
    const cacheKey = `${node.data.label}|${context}`;
    if (!force && descriptionCacheRef.current[cacheKey]) {
      setDescriptionModal({ open:true, nodeId, label:node.data.label, description:descriptionCacheRef.current[cacheKey], loading:false, error:'' });
      return;
    }

    setDescriptionModal({ open:true, nodeId, label:node.data.label, description:'', loading:true, error:'' });
    try {
      const res = await axios.post(`${API_BASE}/describe_node`, {
        label: node.data.label,
        context,
        mindmapId: currentMindmapIdRef.current,
        nodeId,
        force,
      }, { headers: authHeaders() });
      const description = res.data.description || '';
      if (!description.trim()) throw new Error('Empty description returned');
      setDescriptionCache((cache) => ({ ...cache, [cacheKey]: description }));
      setDescriptionModal({ open:true, nodeId, label:node.data.label, description, loading:false, error:'' });
    } catch (err) {
      const errMsg = err.response?.data?.detail || err.message || 'Could not generate description';
      setDescriptionModal({ open:true, nodeId, label:node.data.label, description:'', loading:false, error:`Failed: ${errMsg}` });
    }
  }, [buildNodeContext, authHeaders]);

  /* ── FIX 2: buildData wrapped in useCallback so it has a stable reference ── */
  const buildData = useCallback((data, id) => ({
    ...data,
    onContextMenu: (e, nid) => {
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY, nodeId: nid });
    },
    onAddChild:    addChildToNode,
    onStartEdit:   startEditNode,
    onDelete:      deleteNode,
    onDescribe:    describeNode,
    onLabelCommit: commitLabel,
  }), [addChildToNode, startEditNode, deleteNode, describeNode, commitLabel]);

  const injectCallbacks = useCallback((n) => ({
    ...n,
    draggable: true,
    data: buildData(n.data, n.id),
  }), [buildData]);

  const withCompactMode = useCallback((graphNodes) => {
    const compact = graphNodes.length > COMPACT_NODE_THRESHOLD;
    return graphNodes.map((node) => ({
      ...node,
      data: buildData({ ...node.data, compact }, node.id),
    }));
  }, [buildData]);

  const onNodesChange = useCallback((chs) => setNodes((nds) => applyNodeChanges(chs, nds)), []);
  const onEdgesChange = useCallback((chs) => setEdges((eds) => applyEdgeChanges(chs, eds)), []);

  const onConnect = useCallback((params) => {
    snapshot();
    setNodes((nds) => {
      const targetNode = nds.find((n) => n.id === params.target);
      const color = targetNode?.data?.color || '#6366f1';
      const edge  = {
        ...params,
        id: `e${params.source}-${params.target}-${Date.now()}`,
        animated: false,
        type: 'smoothstep',
        style: { stroke: color, strokeWidth: 2.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color },
      };
      setEdges((eds) => addEdge(edge, eds));
      return nds.map((n) =>
        n.id === params.target ? { ...n, data: { ...n.data, parentId: params.source } } : n
      );
    });
  }, [snapshot]);

  /* ── FIX 3: snapshot added to onPaneDoubleClick deps ── */
  const onPaneDoubleClick = useCallback((event) => {
    const pos   = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const newId = `n-${Date.now()}`;
    const color = LEVEL_COLORS[1];
    snapshot();
    const newNode = {
      id: newId, type: 'mindMapNode',
      data: buildData({ label: 'New Node', level: 1, color, parentId: null, editing: true }, newId),
      position: pos,
      draggable: true,
    };
    setNodes((nds) => [...nds.map((n) => ({ ...n, data: { ...n.data, editing: false } })), newNode]);
  }, [screenToFlowPosition, buildData, snapshot]);

  const onNodeDoubleClick = useCallback((_, node) => {
    startEditNode(node.id);
  }, [startEditNode]);

  /* ── convert backend nodes ── */
  const convertToFlow = useCallback((hierarchicalNodes) => {
    const limitedNodes = limitHierarchicalNodes(hierarchicalNodes);
    const compact = limitedNodes.length > COMPACT_NODE_THRESHOLD;
    const flowNodes = limitedNodes.map((node, idx) => {
      const color = node.color || LEVEL_COLORS[(node.level || 0) % LEVEL_COLORS.length];
      return {
        id: node.id.toString(), type: 'mindMapNode',
        data: buildData({ ...node, color, editing: false, compact }, node.id.toString()),
        position: { x: 200 + idx * 200, y: 100 + (node.level || 0) * 150 },
        draggable: true,
      };
    });
    const keptIds = new Set(flowNodes.map((node) => node.id));
    const flowEdges = limitedNodes.filter((n) => n.parentId && keptIds.has(n.parentId.toString())).map((node) => {
      const color = node.color || LEVEL_COLORS[(node.level || 0) % LEVEL_COLORS.length];
      return makeEdge(node.parentId.toString(), node.id.toString(), color);
    });
    return { nodes: flowNodes, edges: flowEdges, wasLimited: (hierarchicalNodes || []).length > limitedNodes.length };
  }, [buildData]);

  /* ── generate from API ── */
  const generateMindmap = useCallback(async (text, options = {}) => {
    const src = text || inputText;
    if (!src.trim()) return;
    setLoading(true);
    try {
      const endpoint = options.fromTranscript ? 'generate_from_transcript' : 'generate';
      const res  = await axios.post(`${API_BASE}/${endpoint}`, { text: src });
      const { nodes: fn, edges: fe, wasLimited } = convertToFlow(res.data.nodes);
      const laid = applyDagreLayout(fn, fe);
      setNodes(laid);
      setEdges(fe);
      if (wasLimited) showToast('success', `Large map optimized to ${MAX_RENDER_NODES} nodes for smooth editing`);
      setTimeout(() => fitView({ padding: 0.2 }), 100);
      let saved = null;
      if (user?.token) {
        const saveRes = await axios.post(`${API_BASE}/mindmaps`, {
          title: src.slice(0, 80),
          sourceType: options.fromTranscript ? (options.sourceType || 'voice') : 'text',
          sourceText: options.fromTranscript ? '' : src,
          transcript: options.fromTranscript ? src : '',
          nodes: laid,
          edges: fe,
          mediaId: options.mediaId || null,
        }, { headers: authHeaders() });
        saved = saveRes.data;
        setCurrentMindmapId(saved._id);
      }
      const entry = {
        id: saved?._id || Date.now(),
        label: saved?.title || src.slice(0, 60) + (src.length > 60 ? '…' : ''),
        date: new Date().toLocaleString(),
        sourceType: options.fromTranscript ? (options.sourceType || 'voice') : 'text',
        nodes: laid, edges: fe,
      };
      setHistory((h) => {
        const next = [entry, ...h].slice(0, 20);
        if (!user?.token) localStorage.setItem('mf-history', JSON.stringify(next));
        return next;
      });
    } catch (err) {
      alert(err.response?.data?.detail || 'Error generating map. Is the backend running on http://localhost:8000?');
    }
    setLoading(false);
  }, [inputText, convertToFlow, fitView, user?.token, authHeaders, showToast]);

  const magicLayout = () => {
    setNodes((nds) => {
      const laid = applyDagreLayout(nds, edges);
      setTimeout(() => fitView({ padding: 0.2 }), 50);
      return laid;
    });
  };

  /* ── Voice recording ── */
  const startRecording = async () => {
    setUploadError('');
    setUploadStatus('');
    liveTranscriptRef.current = '';
    audioChunksRef.current = [];

    try {
      const stream   = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const mr = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      mr.start(250);
      mediaRecorderRef.current = mr;
      setRecording(true);
      setRecSeconds(0);
      timerRef.current = setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch (err) {
      const errMsg = err.message || 'Microphone permission denied or MediaRecorder unavailable';
      setUploadError(`Failed: ${errMsg}`);
      setRecording(false);
    }
  };

  const stopRecording = async () => {
    clearInterval(timerRef.current);
    setRecording(false);

    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      await new Promise((resolve) => {
        mr.onstop = resolve;
        mr.stop();
        mr.stream?.getTracks().forEach((t) => t.stop());
      });
    }
    mediaRecorderRef.current = null;

    const browserTranscript = '';
    if (browserTranscript) {
      setInputText(browserTranscript);
      setTimeout(() => generateMindmap(browserTranscript), 100);
    } else {
      const chunks = audioChunksRef.current;
      audioChunksRef.current = [];
      if (!chunks.length) { setUploadError('Failed: No audio captured. Please allow microphone access and try again.'); return; }
      const mimeType = chunks[0]?.type || mr?.mimeType || 'audio/webm';
      const ext      = mimeType.includes('ogg') ? '.ogg' : '.webm';
      const blob     = new Blob(chunks, { type: mimeType });
      const file     = new File([blob], `recording-${Date.now()}${ext}`, { type: mimeType });
      await transcribeAndGenerate(file, 'Transcribing voice recording…');
    }
  };

  const transcribeAndGenerate = async (file, statusMsg = 'Extracting transcript…') => {
    setUploadStatus(statusMsg);
    setUploadError('');
    setSidebarTab('media');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res        = await axios.post(`${API_BASE}/transcribe`, fd, { headers: { 'Content-Type': 'multipart/form-data', ...authHeaders() } });
      const transcript = res.data.transcript;
      if (!transcript?.trim()) throw new Error('Empty transcript returned');
      setInputText(transcript);
      setUploadStatus('Generating mindmap…');
      setSidebarTab('generate');
      await generateMindmap(transcript, {
        fromTranscript: true,
        sourceType: file.name.startsWith('recording-') ? 'voice' : 'media',
        mediaId: res.data.mediaId || null,
      });
      setUploadStatus('');
    } catch (err) {
      const errMsg  = err.response?.data?.detail || err.message || 'Unknown error';
      setUploadError(`Failed: ${errMsg}`);
      setUploadStatus('');
    }
  };

  const handleMediaUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const supportedExts = ['.mp3','.mp4','.wav','.webm','.ogg','.m4a','.flac','.mpeg','.mpga'];
    const fileName = file.name.toLowerCase();
    const hasSupportedExt = supportedExts.some((ext) => fileName.endsWith(ext));
    const hasSupportedType = file.type.startsWith('audio/') || file.type.startsWith('video/');
    if (!hasSupportedType && !hasSupportedExt) {
      alert('Please upload an audio or video file.');
      return;
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    await transcribeAndGenerate(file, `Uploading ${file.name}…`);
  };

  const restoreHistory = (item) => {
    setCurrentMindmapId(item.id || item._id || null);
    setNodes(withCompactMode(item.nodes.map(injectCallbacks)));
    setEdges(item.edges);
    setTimeout(() => fitView({ padding: 0.2 }), 100);
    setSidebarTab('generate');
  };

  const deleteHistory = async (id) => {
    askConfirm({
      title:'Delete saved map?',
      body:'This removes the map from your history. Logged-in saved maps are also removed from the backend.',
      confirmText:'Delete',
      onConfirm: async () => {
        closeConfirm();
        if (user?.token && typeof id === 'string') {
          try {
            await axios.delete(`${API_BASE}/mindmaps/${id}`, { headers: authHeaders() });
          } catch (err) {
            setUploadError(`Failed to delete saved map: ${err.response?.data?.detail || err.message}`);
            showToast('error', 'Could not delete saved map');
            return;
          }
        }
        setHistory((h) => {
          const next = h.filter((x) => x.id !== id);
          if (!user?.token) localStorage.setItem('mf-history', JSON.stringify(next));
          return next;
        });
        if (currentMindmapId === id) setCurrentMindmapId(null);
        showToast('success', 'Saved map deleted');
      },
    });
  };

  useEffect(() => {
    if (!user?.token) return;
    const loadSavedMindmaps = async () => {
      try {
        const res = await axios.get(`${API_BASE}/mindmaps`, { headers: authHeaders() });
        const saved = (res.data.mindmaps || []).map((m) => ({
          id: m._id,
          label: m.title || 'Untitled Mindmap',
          date: m.updatedAt ? new Date(m.updatedAt).toLocaleString() : '',
          sourceType: m.sourceType,
          nodes: withCompactMode((m.nodes || []).map(injectCallbacks)),
          edges: m.edges || [],
        }));
        setHistory(saved);
        if (saved.length) {
          setCurrentMindmapId(saved[0].id);
          setNodes(withCompactMode(saved[0].nodes));
          setEdges(saved[0].edges);
          setTimeout(() => fitView({ padding: 0.2 }), 150);
        } else {
          setCurrentMindmapId(null);
          setNodes([]);
          setEdges([]);
        }
      } catch (err) {
        setUploadError(`Could not load saved mindmaps: ${err.response?.data?.detail || err.message}`);
      }
    };
    loadSavedMindmaps();
  }, [user?.token, authHeaders, injectCallbacks, withCompactMode, fitView]);

  useEffect(() => () => {
    clearTimeout(toastTimerRef.current);
    clearTimeout(persistGraphTimerRef.current);
  }, []);

  const saveProfile = useCallback(async (profile) => {
    if (!user?.token) {
      const next = { ...user, ...profile, currentPassword: undefined, newPassword: undefined };
      localStorage.setItem('mf-session', JSON.stringify(next));
      onUserUpdate?.(next);
      showToast('success', 'Profile updated');
      return;
    }

    const payload = {
      name: profile.name,
      email: profile.email,
      avatarUrl: profile.avatarUrl,
      ...(profile.newPassword ? { currentPassword: profile.currentPassword, newPassword: profile.newPassword } : {}),
    };
    try {
      const res = await axios.patch(`${API_BASE}/auth/profile`, payload, { headers: authHeaders() });
      onUserUpdate?.({ ...res.data.user, token:user.token });
      showToast('success', 'Profile updated');
    } catch (err) {
      const message = err.response?.data?.detail || err.message || 'Could not save profile';
      showToast('error', message);
      throw new Error(message);
    }
  }, [user, authHeaders, onUserUpdate, showToast]);

  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  /* ── theme CSS vars ── */
  const themeVars = theme === 'dark' ? {
    '--bg':'#080c18','--sidebar-bg':'rgba(8,12,28,0.92)',
    '--glass-bg':'rgba(255,255,255,0.04)','--glass-border':'rgba(255,255,255,0.1)',
    '--text-primary':'#f1f5f9','--text-secondary':'#94a3b8','--text-muted':'#64748b',
    '--node-bg':'rgba(15,23,42,0.92)','--node-text':'#f1f5f9',
    '--input-bg':'rgba(255,255,255,0.05)','--accent':'#6366f1',
    '--canvas-bg':'#080c18','--dot-color':'#1e293b',
  } : {
    '--bg':'#f0f4ff','--sidebar-bg':'rgba(255,255,255,0.92)',
    '--glass-bg':'rgba(0,0,0,0.04)','--glass-border':'rgba(0,0,0,0.1)',
    '--text-primary':'#0f172a','--text-secondary':'#475569','--text-muted':'#94a3b8',
    '--node-bg':'rgba(255,255,255,0.95)','--node-text':'#0f172a',
    '--input-bg':'rgba(0,0,0,0.04)','--accent':'#6366f1',
    '--canvas-bg':'#f0f4ff','--dot-color':'#cbd5e1',
  };

  const ctxNode = contextMenu ? nodes.find((n) => n.id === contextMenu.nodeId) : null;
  const performanceMode = nodes.length > 18;

  return (
    <div className="mindflow-shell" style={{ display:'flex', height:'100vh', overflow:'hidden', ...themeVars, background:'var(--bg)', fontFamily:"'DM Sans',sans-serif" }}>

      {/* ── SIDEBAR ── */}
      <div className="mindflow-sidebar" style={{
        width: sidebarOpen ? (isMobile ? 'min(88vw, 320px)' : 320) : 0,
        minWidth: sidebarOpen ? (isMobile ? 'min(88vw, 320px)' : 320) : 0,
        position:isMobile ? 'absolute' : 'relative',
        inset:isMobile ? '0 auto 0 0' : 'auto',
        height:'100%',
        overflow:'hidden',
        transition:'width 0.3s cubic-bezier(0.4,0,0.2,1), min-width 0.3s cubic-bezier(0.4,0,0.2,1)',
        background:'var(--sidebar-bg)', backdropFilter:'blur(20px)',
        borderRight:'1px solid var(--glass-border)', display:'flex', flexDirection:'column', zIndex:10,
      }}>
        <div style={{ padding:'18px 18px 0', display:'flex', flexDirection:'column', height:'100%', overflow:'hidden' }}>

          {/* Logo + theme toggle + logout */}
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:18 }}>
            <div style={{ display:'flex', alignItems:'center', gap:10 }}>
              <div style={{ width:34, height:34, borderRadius:10, background:'linear-gradient(135deg,#6366f1,#22d3ee)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                <GitBranch size={18} color="#fff"/>
              </div>
              <div>
                <div style={{ fontSize:16, fontWeight:800, color:'var(--text-primary)', letterSpacing:'-0.5px' }}>MindFlow</div>
                <div style={{ fontSize:10, color:'var(--text-muted)', letterSpacing:1 }}>AI STUDIO</div>
              </div>
            </div>
            <div style={{ display:'flex', gap:6 }}>
              <button
                onClick={() => setProfileOpen(true)}
                title="Profile settings"
                style={{
                  width:30, height:30, borderRadius:'50%', padding:0,
                  background:'var(--glass-bg)', border:'1px solid var(--glass-border)',
                  color:'var(--text-secondary)', cursor:'pointer', overflow:'hidden',
                  display:'flex', alignItems:'center', justifyContent:'center',
                }}
              >
                {user?.avatarUrl ? <img src={user.avatarUrl} alt="Profile" style={{ width:'100%', height:'100%', objectFit:'cover' }}/> : <UserCircle size={18}/>}
              </button>
              <button onClick={() => setTheme(t => t==='dark'?'light':'dark')} style={{ background:'var(--glass-bg)', border:'1px solid var(--glass-border)', borderRadius:8, padding:'6px 8px', cursor:'pointer', color:'var(--text-secondary)' }}>
                {theme==='dark' ? <Sun size={15}/> : <Moon size={15}/>}
              </button>
              {onLogout && (
                <button
                  onClick={() => askConfirm({
                    title:'Log out?',
                    body:'You will return to the sign-in screen. Your saved maps remain available after logging back in.',
                    confirmText:'Log out',
                    onConfirm:() => { closeConfirm(); onLogout(); },
                  })}
                  title="Log out"
                  style={{ background:'var(--glass-bg)', border:'1px solid var(--glass-border)', borderRadius:8, padding:'6px 8px', cursor:'pointer', color:'var(--text-secondary)', fontSize:11, fontWeight:600, fontFamily:'inherit' }}
                >
                  Out
                </button>
              )}
            </div>
          </div>

          {/* User greeting */}
          {user && (
            <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:10 }}>
              👋 Hi, <strong style={{ color:'var(--text-secondary)' }}>{user.name}</strong>
            </div>
          )}

          {/* Tabs */}
          <div style={{ display:'flex', gap:4, marginBottom:14, background:'var(--glass-bg)', borderRadius:10, padding:4 }}>
            {[['generate', <Sparkles size={12}/>, 'Generate'], ['history', <History size={12}/>, 'History'], ['media', <FileAudio size={12}/>, 'Media']].map(([tab, icon, label]) => (
              <button key={tab} onClick={() => setSidebarTab(tab)} style={{
                flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:4,
                padding:'7px 4px', borderRadius:7, border:'none', cursor:'pointer',
                background: sidebarTab===tab ? 'var(--accent)' : 'transparent',
                color: sidebarTab===tab ? '#fff' : 'var(--text-muted)',
                fontSize:12, fontWeight:600, fontFamily:'inherit', transition:'all 0.2s',
              }}>{icon}{label}</button>
            ))}
          </div>

          {/* ── Generate tab ── */}
          {sidebarTab==='generate' && (
            <div style={{ display:'flex', flexDirection:'column', gap:10, flex:1, overflow:'auto', paddingBottom:16 }}>
              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Describe your idea, paste notes, or use speech…"
                style={{ height:160, padding:12, borderRadius:10, border:'1px solid var(--glass-border)', background:'var(--input-bg)', color:'var(--text-primary)', fontSize:13, lineHeight:1.6, resize:'vertical', outline:'none', fontFamily:'inherit' }}
              />
              <button onClick={() => generateMindmap()} disabled={loading || !inputText.trim()} style={{
                padding:'11px', borderRadius:10, border:'none', cursor:'pointer',
                background:'linear-gradient(135deg,#6366f1,#8b5cf6)', color:'#fff', fontSize:13, fontWeight:700,
                display:'flex', alignItems:'center', justifyContent:'center', gap:8,
                opacity:(loading||!inputText.trim())?0.5:1, boxShadow:'0 4px 20px #6366f144', fontFamily:'inherit',
              }}>
                {loading ? <><Loader size={14} style={{ animation:'spin 1s linear infinite' }}/> Generating…</> : <><Sparkles size={14}/> Generate Map</>}
              </button>

              <div style={{ display:'flex', gap:8 }}>
                <button
                  onClick={recording ? stopRecording : startRecording}
                  disabled={loading}
                  style={{
                    flex:1, padding:'9px', borderRadius:10, cursor:loading?'not-allowed':'pointer', fontWeight:600, fontSize:13,
                    background: recording ? 'linear-gradient(135deg,#f43f5e,#fb7185)' : 'var(--glass-bg)',
                    border: recording ? 'none' : '1px solid var(--glass-border)',
                    color: recording ? '#fff' : 'var(--text-secondary)',
                    display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontFamily:'inherit',
                    opacity: loading ? 0.5 : 1,
                  }}
                >
                  {recording ? <><MicOff size={13}/> Stop & Generate {fmtTime(recSeconds)}</> : <><Mic size={13}/> Record Voice</>}
                </button>
                <button
                  onClick={() => askConfirm({
                    title:'Clear canvas?',
                    body:'This removes the current nodes and text from the editor on this device.',
                    confirmText:'Clear',
                    onConfirm:() => {
                      closeConfirm();
                      setNodes([]);
                      setEdges([]);
                      setInputText('');
                      localStorage.removeItem('mf-graph');
                      showToast('success', 'Canvas cleared');
                    },
                  })}
                  style={{ padding:'9px 13px', borderRadius:10, background:'var(--glass-bg)', border:'1px solid var(--glass-border)', color:'var(--text-muted)', cursor:'pointer' }}
                >
                  <Trash2 size={14}/>
                </button>
              </div>

              {recording && (
                <div style={{ display:'flex', flexDirection:'column', gap:6, padding:'10px 12px', borderRadius:8, background:'#f43f5e15', border:'1px solid #f43f5e33' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                    <div style={{ width:7, height:7, borderRadius:'50%', background:'#f43f5e', animation:'pulse 1s infinite' }}/>
                    <span style={{ fontSize:12, color:'#f43f5e', fontWeight:600 }}>Recording… {fmtTime(recSeconds)}</span>
                  </div>
                  <div style={{ fontSize:11, color:'var(--text-muted)' }}>
                    Speak clearly. Audio is sent to backend Whisper after you click <b>Stop & Generate</b>.
                  </div>
                </div>
              )}

              {/* Toolbar */}
              <div style={{ borderTop:'1px solid var(--glass-border)', paddingTop:10, display:'flex', gap:6, flexWrap:'wrap' }}>
                <button onClick={undo}        disabled={!undoStack.length} title="Undo (Ctrl+Z)" style={{ ...toolBtn, opacity:undoStack.length?1:0.35 }}>↩ Undo</button>
                <button onClick={redo}        disabled={!redoStack.length} title="Redo (Ctrl+Y)" style={{ ...toolBtn, opacity:redoStack.length?1:0.35 }}>↪ Redo</button>
                <button onClick={magicLayout} style={toolBtn}><GitBranch size={12}/> Layout</button>
                <button onClick={() => exportSVG(nodes, edges)} disabled={!nodes.length} style={{ ...toolBtn, opacity:nodes.length?1:0.4 }}><Download size={12}/> SVG</button>
              </div>

              {/* Hints */}
              <div style={{ marginTop:4, padding:'10px 12px', borderRadius:10, background:'var(--glass-bg)', border:'1px solid var(--glass-border)' }}>
                <div style={{ fontSize:11, color:'var(--text-muted)', lineHeight:1.7 }}>
                  <div>🖱️ <b style={{color:'var(--text-secondary)'}}>Right-click</b> any node → context menu</div>
                  <div>✏️ <b style={{color:'var(--text-secondary)'}}>Double-click</b> node → rename inline</div>
                  <div>➕ <b style={{color:'var(--text-secondary)'}}>Double-click canvas</b> → new free node</div>
                  <div>🔗 Drag <b style={{color:'var(--text-secondary)'}}>handles</b> to connect nodes</div>
                </div>
              </div>
            </div>
          )}

          {/* ── History tab ── */}
          {sidebarTab==='history' && (
            <div style={{ flex:1, overflow:'auto', display:'flex', flexDirection:'column', gap:8, paddingBottom:16 }}>
              {history.length === 0
                ? <div style={{ color:'var(--text-muted)', fontSize:13, textAlign:'center', marginTop:40 }}>No history yet</div>
                : history.map((item) => <HistoryItem key={item.id} item={item} onRestore={restoreHistory} onDelete={deleteHistory}/>)
              }
            </div>
          )}

          {/* ── Media tab ── */}
          {sidebarTab==='media' && (
            <div style={{ display:'flex', flexDirection:'column', gap:10, paddingBottom:16 }}>
              <div style={{ fontSize:12, color:'var(--text-muted)', lineHeight:1.5 }}>
                Upload <strong style={{color:'var(--text-secondary)'}}>MP3 · MP4 · WAV · WebM · OGG</strong> — the backend transcribes it and generates a mindmap.
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); e.currentTarget.style.borderColor = '#6366f1'; }}
                onDragLeave={(e) => { e.currentTarget.style.borderColor = 'var(--glass-border)'; }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.currentTarget.style.borderColor = 'var(--glass-border)';
                  const f = e.dataTransfer.files[0];
                  if (f) { const dt = new DataTransfer(); dt.items.add(f); fileInputRef.current.files = dt.files; handleMediaUpload({ target: fileInputRef.current }); }
                }}
                style={{ border:'2px dashed var(--glass-border)', borderRadius:12, padding:'28px 16px', textAlign:'center', cursor:'pointer', background:'var(--glass-bg)', transition:'border-color 0.2s' }}
              >
                <Upload size={26} color="var(--text-muted)" style={{ marginBottom:6 }}/>
                <div style={{ fontSize:13, color:'var(--text-secondary)', fontWeight:600 }}>Drop or click to browse</div>
                <div style={{ fontSize:11, color:'var(--text-muted)', marginTop:3 }}>MP3 · MP4 · WAV · WebM · OGG</div>
              </div>

              <input ref={fileInputRef} type="file" accept=".mp3,.mp4,.wav,.webm,.ogg,audio/*,video/*" onChange={handleMediaUpload} style={{ display:'none' }}/>

              {uploadStatus && (
                <div style={{ padding:'9px 12px', borderRadius:8, background:'#6366f115', border:'1px solid #6366f133', fontSize:12, color:'#6366f1', display:'flex', alignItems:'center', gap:8 }}>
                  <Loader size={12} style={{ animation:'spin 1s linear infinite' }}/>{uploadStatus}
                </div>
              )}
              {uploadError && (
                <div style={{ padding:'9px 12px', borderRadius:8, background:'#f43f5e15', border:'1px solid #f43f5e33', fontSize:12, color:'#f43f5e' }}>
                  ⚠️ {uploadError}
                </div>
              )}

              <div style={{ borderTop:'1px solid var(--glass-border)', paddingTop:10 }}>
                <div style={{ fontSize:11, color:'var(--text-muted)', marginBottom:8 }}>Or record directly:</div>
                <button
                  onClick={recording ? stopRecording : startRecording}
                  style={{
                    width:'100%', padding:'10px', borderRadius:10, cursor:'pointer', fontWeight:600, fontSize:13,
                    background: recording ? 'linear-gradient(135deg,#f43f5e,#fb7185)' : 'var(--glass-bg)',
                    border: recording ? 'none' : '1px solid var(--glass-border)',
                    color: recording ? '#fff' : 'var(--text-secondary)',
                    display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontFamily:'inherit',
                  }}
                >
                  {recording ? <><MicOff size={13}/> Stop & Generate {fmtTime(recSeconds)}</> : <><Mic size={13}/> Record Voice</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── SIDEBAR TOGGLE ── */}
      <button className="sidebar-toggle" onClick={() => setSidebarOpen(o => !o)} style={{
        position:'absolute', left:sidebarOpen ? (isMobile ? 'calc(min(88vw, 320px) - 10px)' : 310) : 0, top:'50%', transform:'translateY(-50%)',
        zIndex:20, background:'var(--accent)', border:'none', borderRadius:'0 8px 8px 0',
        padding:'10px 5px', cursor:'pointer', color:'#fff', transition:'left 0.3s cubic-bezier(0.4,0,0.2,1)',
      }}>
        {sidebarOpen ? <ChevronLeft size={15}/> : <ChevronRight size={15}/>}
      </button>

      {/* ── CANVAS ── */}
      <div ref={reactFlowWrapper} style={{ flex:1, position:'relative' }}>
        <ReactFlow
          nodes={nodes} edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          onNodeDoubleClick={onNodeDoubleClick}
          onPaneClick={() => {
            setContextMenu(null);
            setNodes((nds) => nds.map((n) => n.data.editing ? { ...n, data: { ...n.data, editing: false } } : n));
          }}
          onPaneDoubleClick={onPaneDoubleClick}
          nodesDraggable={true}
          nodesConnectable={true}
          elementsSelectable={true}
          onConnect={onConnect}
          onNodeDragStart={() => {
            draggingRef.current = true;
            clearTimeout(persistGraphTimerRef.current);
          }}
          onNodeDragStop={() => {
            draggingRef.current = false;
            setTimeout(() => persistGraph(), 0);
          }}
          fitView
          onlyRenderVisibleElements
          elevateNodesOnSelect={false}
          elevateEdgesOnSelect={false}
          style={{ background:'var(--canvas-bg)' }}
          connectionLineStyle={{ stroke:'#6366f1', strokeWidth:2 }}
          defaultEdgeOptions={{ animated:false, type:'smoothstep', style:{ stroke:'#6366f1', strokeWidth:2.5 }, markerEnd:{ type:MarkerType.ArrowClosed, color:'#6366f1' } }}
        >
          <Controls style={{ background:'var(--glass-bg)', border:'1px solid var(--glass-border)' }}/>
          {!performanceMode && (
            <Background variant="dots" gap={24} color="var(--dot-color)"/>
          )}
          {!performanceMode && (
            <MiniMap style={{ background:'var(--glass-bg)', border:'1px solid var(--glass-border)' }} nodeColor={(n) => n.data?.color || '#6366f1'}/>
          )}

          <Panel position="bottom-center">
            <button
              onClick={() => {
                const newId = `n-${Date.now()}`;
                const color = LEVEL_COLORS[1];
                snapshot();
                setNodes((nds) => [...nds, {
                  id: newId, type:'mindMapNode',
                  data: buildData({ label:'New Node', level:1, color, parentId:null, editing:true }, newId),
                  position:{ x: 400 + Math.random()*200-100, y: 300 + Math.random()*100-50 },
                  draggable:true,
                }]);
              }}
              style={{
                display:'flex', alignItems:'center', gap:8, padding:'10px 20px',
                borderRadius:50, border:'none', cursor:'pointer', fontFamily:'inherit',
                background:'linear-gradient(135deg,#6366f1,#22d3ee)',
                color:'#fff', fontSize:13, fontWeight:700,
                boxShadow:'0 4px 24px #6366f166', marginBottom:16,
              }}
            >
              <Plus size={16}/> Add Free Node
            </button>
          </Panel>

          {nodes.length === 0 && (
            <Panel position="top-center">
              <div style={{ marginTop:60, padding:'20px 32px', borderRadius:16, background:'var(--glass-bg)', border:'1px solid var(--glass-border)', backdropFilter:'blur(12px)', textAlign:'center', color:'var(--text-muted)' }}>
                <GitBranch size={32} style={{ marginBottom:10, color:'var(--accent)' }}/>
                <div style={{ fontSize:16, fontWeight:600, color:'var(--text-secondary)', marginBottom:4 }}>Canvas is empty</div>
                <div style={{ fontSize:13 }}>Generate a map, or <strong style={{color:'var(--accent)'}}>double-click</strong> anywhere to start</div>
              </div>
            </Panel>
          )}
        </ReactFlow>

        {contextMenu && ctxNode && (
          <ContextMenu
            x={contextMenu.x} y={contextMenu.y}
            nodeId={contextMenu.nodeId}
            nodeData={ctxNode.data}
            isRoot={!ctxNode.data.parentId && ctxNode.data.level === 0}
            onClose={() => setContextMenu(null)}
            onEdit={()        => startEditNode(contextMenu.nodeId)}
            onAddChild={()    => addChildToNode(contextMenu.nodeId)}
            onAddSibling={()  => addSiblingToNode(contextMenu.nodeId)}
            onDescribe={()    => describeNode(contextMenu.nodeId)}
            onDelete={()      => deleteNode(contextMenu.nodeId)}
          />
        )}

        <DescriptionModal
          state={descriptionModal}
          onClose={() => setDescriptionModal({ open:false })}
          onRegenerate={() => descriptionModal.nodeId && describeNode(descriptionModal.nodeId, true)}
        />

        <ProfileModal
          open={profileOpen}
          user={user}
          onClose={() => setProfileOpen(false)}
          onSave={saveProfile}
        />
        <ConfirmDialog state={confirmState} onCancel={closeConfirm} />
        <Toast toast={toast} onClose={() => setToast(null)} />
      </div>

      {/* ── GLOBAL STYLES ── */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap');
        * { box-sizing:border-box; }
        body { margin:0; }
        @keyframes spin  { to { transform:rotate(360deg); } }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.3} }
        ::-webkit-scrollbar { width:4px; }
        ::-webkit-scrollbar-thumb { background:var(--glass-border); border-radius:4px; }
        .react-flow__attribution { display:none; }
        .react-flow__handle { transition: transform 0.1s; }
        .react-flow__handle:hover { transform: scale(1.4); }
        .react-flow__node { transition: none !important; will-change: transform; }
        .react-flow__node:hover { filter: none; }
        .react-flow__node.selected { filter: none; }
        .react-flow__edge-path { transition: none !important; }
        button { transition: background .18s, border-color .18s, color .18s, opacity .18s, transform .18s; }
        button:not(:disabled):hover { filter: brightness(1.08); }
        button:focus-visible, input:focus-visible, textarea:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        input::placeholder, textarea::placeholder { color: var(--text-muted); }
        @media (max-width: 720px) {
          .mindflow-shell { min-height: 100dvh; }
          .mindflow-sidebar { box-shadow: 14px 0 48px rgba(0,0,0,.42); }
          .sidebar-toggle { top: 72px !important; transform: none !important; }
          .react-flow__minimap { width: 120px !important; height: 90px !important; }
          .react-flow__controls { transform: scale(.9); transform-origin: bottom left; }
        }
      `}</style>
    </div>
  );
};

/* ── FIX 1 + FIX 3: export forwards props correctly ── */
export default function App({ onLogout, user, onUserUpdate }) {
  return (
    <ReactFlowProvider>
      <MindmapCanvas onLogout={onLogout} user={user} onUserUpdate={onUserUpdate} />
    </ReactFlowProvider>
  );
}
