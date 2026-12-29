import React,{lazy,useEffect,useRef,useState,Suspense} from 'react';
import About from './About';

import {PublicPeople,PublicEvents,PublicGallery,PublicNotices,PublicSponsors,PublicImpact,PublicHeroImage} from '../NssPublic';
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
   <PublicHeroImage/>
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
