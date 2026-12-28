import React,{lazy} from 'react';
import {Link} from 'react-router-dom';
import About from './About';
import Testimonial from './Testimonial';
import {PublicPeople,PublicEvents,PublicGallery} from '../NssPublic';
import NssBanner from '../NssBanner';
import '../NssTheme.css';

const Gallery=lazy(()=>import("./Gallery"));
const PostBearer=lazy(()=>import("./PostBearer"));
const EventsHome=lazy(()=>import("./EventsHome"));


export default function Homecompo(){
 return <main className="nss-home">
   <NssBanner/>
   <section className="nss-hero">
    <div className="nss-hero-copy"><p className="nss-hero-eyebrow">National Service Scheme · BIT Sindri</p><h1>Not me,<br/>but you.</h1><p>Serving our community, empowering students and building a culture of social responsibility.</p><div className="nss-hero-actions"><Link className="nss-primary-link" to="/Eventdiscription">Explore our events</Link><Link className="nss-outline-link" to="/AboutPage">About NSS</Link></div></div>
    <img src="/images/img1.jpeg" alt="NSS BIT Sindri community activities" fetchPriority="high"/>
   </section>
   <About/>
   <PublicEvents Fallback={EventsHome} compact/>
   <PublicPeople Fallback={PostBearer} leaders compact/>
   <PublicGallery Fallback={Gallery} compact/>
   <Testimonial/>
 </main>;
}
