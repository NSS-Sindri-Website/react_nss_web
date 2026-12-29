// Client-only PDF generation; no report data leaves the authorized browser.
const enc=new TextEncoder();
export function buildPdf(images){
 if(!images.length)throw new Error('No PDF pages');
 const parts=[],offsets=[0];let size=0;const add=v=>{const a=typeof v==='string'?enc.encode(v):v;parts.push(a);size+=a.byteLength;};
 const obj=(n,body)=>{offsets[n]=size;add(n+' 0 obj\n');body();add('\nendobj\n');};
 add('%PDF-1.4\n');obj(1,()=>add('<< /Type /Catalog /Pages 2 0 R >>'));
 obj(2,()=>add('<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'));
 images.forEach(({bytes,width,height},i)=>{const n=3+i*3;obj(n,()=>add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R >>'));obj(n+1,()=>{add('<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n');add(bytes);add('\nendstream')});const commands='q\n595 0 0 842 0 0 cm\n/Im Do\nQ\n';obj(n+2,()=>add('<< /Length '+enc.encode(commands).length+' >>\nstream\n'+commands+'endstream'));});
 const xref=size;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');return new Blob(parts,{type:'application/pdf'});
}
const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((n||0)/100);
export function reportSections(r){return [
 ['Financial summary',[['Opening balance',money(r.openingPaise)],['Income',money(r.incomePaise)],['Expenditure',money(r.spentPaise)],['Closing balance',money(r.closingPaise)],['Total events',r.eventsCount]]],
 ['Event budget and paid expenditure',(r.breakdown||[]).map(x=>[...(x.officialId?[x.officialId]:[]),x.title,'Budget: '+money(x.budgetPaise),'Paid: '+money(x.spentPaise)])],
 ['Event-wise itemized budget and expenditure',(r.eventDetails||[]).map(x=>[x.event,x.category,'Budget: '+money(x.budgetPaise),'Actual: '+money(x.spentPaise),'Balance: '+money(x.variancePaise)])],
 ['Income sources',Object.entries(r.incomeBySource||{}).map(([k,v])=>[k,money(v)])],['Expense categories',Object.entries(r.expenseByCategory||{}).map(([k,v])=>[k,money(v)])],
 ['Posted transactions',(r.transactions||[]).map(x=>[...(x.officialId?[x.officialId]:[]),x.date,x.kind,x.eventTitle,x.category,x.description,x.payer,money(x.amountPaise),x.mode,x.reference])],
 ['Pending bills',(r.outstanding||[]).map(x=>[...(x.officialId?[x.officialId]:[]),x.date,x.eventTitle,x.description,money(x.amountPaise),x.status])],
 ['Notes',[[String(r.undatedEvents||0)+' undated legacy events excluded from the event count.']]]
 ];}
export function downloadReportPdf(r){
 const width=1240,height=1754,margin=70,pageBottom=height-105,canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');if(!ctx)throw new Error('PDF rendering unavailable');const images=[];let y=0,page=0;
 const line=(text,x,at,weight='400',size=24,color='#162c43')=>{ctx.font=weight+' '+size+'px Arial, sans-serif';ctx.fillStyle=color;ctx.fillText(String(text),x,at);};
 const begin=()=>{page++;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);ctx.fillStyle='#263676';ctx.fillRect(0,0,width,170);line('NSS BIT SINDRI',margin,67,'700',37,'#ffffff');line('FINANCIAL REPORT  |  '+r.from+' to '+r.to,margin,113,'400',25,'#ffffff');y=220;};
 const finish=()=>{ctx.strokeStyle='#cbd5e1';ctx.beginPath();ctx.moveTo(margin,height-80);ctx.lineTo(width-margin,height-80);ctx.stroke();line('NSS BIT Sindri  |  Authorized internal report',margin,height-40,'400',19);line('Page '+page,width-200,height-40,'400',19);const raw=atob(canvas.toDataURL('image/jpeg',0.88).split(',')[1]);images.push({bytes:Uint8Array.from(raw,c=>c.charCodeAt(0)),width,height});};
 const wrap=text=>{ctx.font='400 24px Arial, sans-serif';const max=width-2*margin-35,lines=[];let current='';for(const ch of Array.from(String(text))){if(current&&ctx.measureText(current+ch).width>max){lines.push(current);current=ch;}else current+=ch;}if(current)lines.push(current);return lines.length?lines:[''];};
 const space=n=>{if(y+n>pageBottom){finish();begin();}};begin();for(const [heading,rows] of reportSections(r)){space(95);ctx.fillStyle='#e6edf5';ctx.fillRect(margin,y-32,width-2*margin,48);line(heading,margin+15,y,'700',27);y+=54;for(const row of rows.length?rows:[['No matching records.']]){const text=row.filter(v=>v!==''&&v!==null&&v!==undefined).join('  |  '),lines=wrap(text);for(const textLine of lines){space(37);line(textLine,margin+15,y);y+=34;}y+=13;ctx.strokeStyle='#e2e8f0';ctx.beginPath();ctx.moveTo(margin+15,y-6);ctx.lineTo(width-margin-15,y-6);ctx.stroke();}y+=30;}finish();
 const url=URL.createObjectURL(buildPdf(images)),a=document.createElement('a');a.href=url;a.download='NSS-financial-report-'+r.from+'_'+r.to+'.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
