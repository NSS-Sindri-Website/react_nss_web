import React,{useState} from 'react';
import {api} from './nssClient';
import './ContactUs.css';

const empty={name:'',number:'',email:'',message:'',website:''};
export function ContactForm(){
 const [data,setData]=useState(empty),[busy,setBusy]=useState(false),[notice,setNotice]=useState(null);
 const change=e=>setData(old=>({...old,[e.target.name]:e.target.value}));
 async function send(e){e.preventDefault();if(busy)return;setBusy(true);setNotice(null);try{await api(null,null,{action:'contactSubmit',...data});setData(empty);setNotice({ok:true,text:'Thank you! Your message has been sent to NSS BIT Sindri.'})}catch(e){setNotice({ok:false,text:e.message})}finally{setBusy(false)}}
 return <form className="nss-contact-form" onSubmit={send}>
  <label>Full name<input name="name" value={data.name} onChange={change} maxLength={120} autoComplete="name" required placeholder="Enter your name"/></label>
  <label>Phone number<input type="tel" name="number" value={data.number} onChange={change} maxLength={40} autoComplete="tel" required placeholder="Enter your phone number"/></label>
  <label>Email address<input type="email" name="email" value={data.email} onChange={change} maxLength={254} autoComplete="email" required placeholder="Enter your email"/></label>
  <label>Message<textarea name="message" value={data.message} onChange={change} maxLength={4000} required rows={5} placeholder="How can we help?"/></label>
  <div className="nss-contact-honeypot" aria-hidden="true"><label>Website<input name="website" value={data.website} onChange={change} tabIndex={-1} autoComplete="off"/></label></div>
  <p className="nss-contact-privacy">Your contact details and message are visible to authorized NSS office users only.</p>
  <button type="submit" disabled={busy}>{busy?'Sending...':'Send message'}</button>
  {notice&&<p className={'nss-contact-result '+(notice.ok?'ok':'error')} role={notice.ok?'status':'alert'}>{notice.text}</p>}
 </form>
}
export default function ContactUs(){
 return <main className="nss-contact-page"><div className="nss-contact-shell"><section className="nss-contact-details"><h1>Contact NSS BIT Sindri</h1><p>For questions, event enquiries or opportunities to volunteer, send us a message.</p><h2>Address</h2><p>BIT Sindri, Dhanbad, Jharkhand 828321</p><h2>Phone</h2><a href="tel:+917488996650">+91 74889 96650</a><a href="tel:+917903432889">+91 79034 32889</a><h2>Email</h2><a href="mailto:nssbitsindri@gmail.com">nssbitsindri@gmail.com</a></section><section className="nss-contact-panel"><h2>Send us a message</h2><ContactForm/></section></div></main>
}
