import React,{lazy,useEffect,useRef,useState,Suspense} from 'react';
import {Link} from 'react-router-dom';
import About from './About';

import {PublicPeople,PublicEvents,PublicGallery,PublicNotices,PublicSponsors,PublicImpact} from '../NssPublic';
import NssBanner from '../NssBanner';
import '../NssTheme.css';

const Testimonial=lazy(()=>import('./Testimonial'));
const Gallery=lazy(()=>import("./Gallery"));
const PostBearer=lazy(()=>import("./PostBearer"));
const EventsHome=lazy(()=>import("./EventsHome"));


function DeferredTestimonial(){const root=useRef(null),[ready,setReady]=useState(false);useEffect(()=>{if(typeof IntersectionObserver==='undefined'){setReady(true);return;}const observer=new IntersectionObserver(entries=>{if(entries.some(x=>x.isIntersecting)){setReady(true);observer.disconnect()}},{rootMargin:'350px'});if(root.current)observer.observe(root.current);return()=>observer.disconnect()},[]);return <div ref={root} className="nss-deferred-testimonial">{ready&&<Suspense fallback={<div className="nss-loading" role="status"><span className="nss-loading-ring" aria-hidden="true"/>Loading testimonials...</div>}><Testimonial/></Suspense>}</div>}
export default function Homecompo(){
 return <main className="nss-home">
   <NssBanner/>
   <section className="nss-hero">
    <div className="nss-hero-copy"><p className="nss-hero-eyebrow">National Service Scheme · BIT Sindri</p><h1>Not me,<br/>but you.</h1><p>Serving our community, empowering students and building a culture of social responsibility.</p><div className="nss-hero-actions"><Link className="nss-primary-link" to="/Eventdiscription">Explore our events</Link><Link className="nss-outline-link" to="/AboutPage">About NSS</Link></div></div>
    <img src="/images/img1.jpeg" alt="NSS BIT Sindri community activities" fetchPriority="high"/>
   </section>
   <PublicNotices/>
   <About/>
   <PublicImpact/>
   <PublicSponsors/>
   <PublicEvents Fallback={EventsHome} compact/>
   <PublicPeople Fallback={PostBearer} leaders compact/>
   <PublicGallery Fallback={Gallery} compact/>
   <DeferredTestimonial/>
 </main>;
}
