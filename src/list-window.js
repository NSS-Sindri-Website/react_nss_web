export const PAGE_SIZES=[20,50,100];
export function pageWindow(rows,page,size){
 const pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(Math.max(1,page),pages),start=(current-1)*size;
 return {rows:rows.slice(start,start+size),page:current,pages,total:rows.length,first:rows.length?start+1:0,last:Math.min(start+size,rows.length)};
}
export function recordDay(value){
 if(!value)return '';
 const s=String(value);
 if(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(s))return s.slice(0,10);
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
 return new Date(d.getTime()+19800000).toISOString().slice(0,10);
}
export function filterRecords(rows,{search='',fields=[],group='',groupField='',from='',to='',dateField=''}={}){
 const q=search.trim().toLowerCase();
 return rows.filter(r=>{
  if(q&&!fields.some(k=>(typeof r[k]==='object'&&r[k]!==null?JSON.stringify(r[k]):String(r[k]??'')).toLowerCase().includes(q)))return false;
  if(group&&String(r[groupField]??'')!==group)return false;
  if(from||to){const day=recordDay(r[dateField]);if(!day||(from&&day<from)||(to&&day>to))return false;}
  return true;
 });
}
