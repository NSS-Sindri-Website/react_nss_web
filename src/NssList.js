import React,{useState,useMemo,useEffect} from 'react';
import {PAGE_SIZES,pageWindow,filterRecords} from './list-window';

export function usePager(rows,resetKey=''){
 const [size,setSize]=useState(20),[position,setPosition]=useState({key:resetKey,page:1});
 const p=pageWindow(rows,position.key===resetKey?position.page:1,size);
 return {...p,size,setSize:n=>{setSize(Number(n));setPosition({key:resetKey,page:1})},setPage:n=>setPosition({key:resetKey,page:n})};
}
export function Pager({pager:p,disabled=false}){
 return <div className="nss-pagination"><span role="status">{p.first}–{p.last} of {p.total} records</span><label>Per page <select aria-label="Records per page" value={p.size} disabled={disabled} onChange={e=>p.setSize(e.target.value)}>{PAGE_SIZES.map(n=><option key={n}>{n}</option>)}</select></label><div className="nss-page-buttons"><button type="button" className="nss-button secondary" disabled={disabled||p.page===1} onClick={()=>p.setPage(1)} aria-label="First page">«</button><button type="button" className="nss-button secondary" disabled={disabled||p.page===1} onClick={()=>p.setPage(p.page-1)} aria-label="Previous page">‹</button><span>Page {p.page} / {p.pages}</span><button type="button" className="nss-button secondary" disabled={disabled||p.page===p.pages} onClick={()=>p.setPage(p.page+1)} aria-label="Next page">›</button><button type="button" className="nss-button secondary" disabled={disabled||p.page===p.pages} onClick={()=>p.setPage(p.pages)} aria-label="Last page">»</button></div></div>;
}
export function useFilteredList(rows,{fields,groupField='',dateField='',resetKey=''}){
 const [search,setSearch]=useState(''),[group,setGroup]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const groups=useMemo(()=>groupField?[...new Set(rows.map(r=>r[groupField]).filter(x=>x!==null&&x!==undefined&&x!==''))].map(String).sort():[],[rows,groupField]);
 const matches=useMemo(()=>filterRecords(rows,{search,fields,group,groupField,from,to,dateField}),[rows,search,fields,group,groupField,from,to,dateField]);
 const pager=usePager(matches,JSON.stringify([resetKey,search,group,from,to]));
 return {search,setSearch,group,setGroup,from,setFrom,to,setTo,groups,groupField,dateField,matches,pager,clear:()=>{setSearch('');setGroup('');setFrom('');setTo('')}};
}
export function ListFilters({list:l,groupLabel='Group'}){
 return <div className="nss-list-filters"><label>Search<input aria-label="Search records" type="search" placeholder="Search records" value={l.search} onChange={e=>l.setSearch(e.target.value)}/></label>{l.groupField&&<label>{groupLabel}<select value={l.group} onChange={e=>l.setGroup(e.target.value)}><option value="">All</option>{l.groups.map(g=><option key={g}>{g}</option>)}</select></label>}{l.dateField&&<><label>From date<input aria-label="From date" type="date" value={l.from} onChange={e=>l.setFrom(e.target.value)}/></label><label>To date<input aria-label="To date" type="date" value={l.to} min={l.from||undefined} onChange={e=>l.setTo(e.target.value)}/></label></>}<button type="button" className="nss-button secondary" onClick={l.clear}>Clear filters</button></div>;
}
// Printing preserves every row in the report; on-screen lists remain bounded.
export function usePrintAll(){
 const [printing,setPrinting]=useState(false);
 useEffect(()=>{const before=()=>setPrinting(true),after=()=>setPrinting(false);window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);return()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after)}},[]);
 return printing;
}
