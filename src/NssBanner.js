import React,{useEffect,useRef,useState} from 'react';
import {api,subscribePublic} from './nssClient';
import './NssTheme.css';

const recorded=new Set();
function seen(key){try{return recorded.has(key)||localStorage.getItem(key)==='1';}catch{return recorded.has(key);}}
function remember(key){recorded.add(key);try{localStorage.setItem(key,'1');}catch{/* browser storage unavailable */}}
export default function NssBanner(){
 const [banner,setBanner]=useState(null);const dialog=useRef(null),previous=useRef(null);
 useEffect(()=>{let live=true;const refresh=()=>api({public:'banners'}).then(rows=>{if(!live)return;const now=new Date().toISOString();const next=rows.find(r=>r.startsAt<=now&&now<r.endsAt&&!seen('nss-banner:'+r.id+':'+r.updatedAt));if(next){remember('nss-banner:'+next.id+':'+next.updatedAt);setBanner(next);}}).catch(()=>{});const stop=subscribePublic(refresh);refresh();return()=>{live=false;stop()};},[]);
 useEffect(()=>{if(!banner||!dialog.current)return;const el=dialog.current;previous.current=document.activeElement;el.showModal();const timer=setTimeout(()=>setBanner(null),Math.min(2147483647,Math.max(0,Date.parse(banner.endsAt)-Date.now())));return()=>{clearTimeout(timer);if(el.open)el.close();previous.current?.focus?.();};},[banner]);
 if(!banner)return null;
 return <dialog ref={dialog} className={'nss-popup popup-'+banner.animation} aria-labelledby="nss-popup-title" onCancel={e=>{e.preventDefault();setBanner(null)}} onClick={e=>{if(e.target===dialog.current)setBanner(null)}}><article><button className="nss-popup-close" aria-label="Close event announcement" onClick={()=>setBanner(null)} autoFocus>×</button>{banner.mediaUrl&&(banner.mediaType==='video'?<video src={banner.mediaUrl} controls playsInline preload="metadata"/>:<img src={banner.mediaUrl} alt={banner.title}/>)}<section><span className="nss-event-label">NSS BIT Sindri · Announcement</span><h2 id="nss-popup-title">{banner.title}</h2>{banner.description&&<p>{banner.description}</p>}<div className="nss-popup-links">{banner.link&&<a href={banner.link} className="nss-button" target="_blank" rel="noopener noreferrer">{banner.linkLabel}</a>}{banner.attachmentUrl&&<a href={banner.attachmentUrl} target="_blank" rel="noopener noreferrer">Open {banner.attachmentName||'attachment'}</a>}</div></section></article></dialog>;
}
