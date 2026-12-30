import React,{lazy,Suspense,useEffect} from "react";
import Home from "./Conponent/Homecompo";
import { BrowserRouter, Route, Routes, useLocation, Navigate } from "react-router-dom";
import NssLoading from './NssLoading';
import {PublicPeople,PublicEvents,PublicGallery,PublicVerify} from './NssPublic';
import Navbar from "./Conponent/Navbar";
import Footer from "./Conponent/Footer";

const AboutPage=lazy(()=>import("./Conponent/AboutPage"));
const TermAndCondition=lazy(()=>import("./TermAndCondition"));
const ContactUs=lazy(()=>import("./ContactUs"));
const Policy=lazy(()=>import("./Conponent/Policy"));
const WebTechMembers=lazy(()=>import("./Conponent/WebTechMembers"));
const NssAdmin=lazy(()=>import('./NssAdmin'));
const Eventsdiscription=lazy(()=>import("./Conponent/Eventsdiscription"));
const GalleryFullPage=lazy(()=>import("./GalleryFullPage"));
const Members=lazy(()=>import("./Conponent/Members"));
const M17=lazy(()=>import("./Conponent/M17"));
const M18=lazy(()=>import("./Conponent/M18"));
const M19=lazy(()=>import("./Conponent/M19"));
const M20=lazy(()=>import("./Conponent/M20"));
const M21=lazy(()=>import("./Conponent/M21"));
const M22=lazy(()=>import("./Conponent/M22"));
const M23=lazy(()=>import("./Conponent/M23"));
const E19=lazy(()=>import("./Conponent/E19"));
const E20=lazy(()=>import("./Conponent/E20"));
const E21=lazy(()=>import("./Conponent/E21"));
const E22=lazy(()=>import("./Conponent/E22"));
const E23=lazy(()=>import("./Conponent/E23"));
const E24=lazy(()=>import("./Conponent/E24"));
const E25=lazy(()=>import("./Conponent/E25"));
const E26=lazy(()=>import("./Conponent/E26"));


function SiteRoutes() {
  const location=useLocation();
  useEffect(()=>{window.scrollTo({top:0,behavior:"auto"})},[location.pathname]);
  if(window.location.hostname==='admin.nssbitsindri.in'&&location.pathname==='/')return <Navigate to="/nss-login?tab=admin" replace/>;
  if(location.pathname==='/admin'||location.pathname.startsWith('/nss-admin'))return <Navigate to="/nss-login?tab=admin" replace/>;
  if(location.pathname.startsWith('/nss-user'))return <Navigate to="/nss-login?tab=user" replace/>;
  if(location.pathname==='/nss-login')return <NssAdmin/>;
  return (
    <div>
        <Navbar />
        <Suspense fallback={<NssLoading label="Loading page..."/>}><Routes>
          <Route path="/" element={<Home />} />
          <Route path="/AboutPage" element={<AboutPage />} />
          <Route path="/Eventdiscription" element={<PublicEvents Fallback={Eventsdiscription}/>} />
          <Route path="/GalleryFullPage" element={<PublicGallery Fallback={GalleryFullPage}/>} />
          <Route path="/TermAndCondition" element={<TermAndCondition />} />
          <Route path="/ContactUs" element={<ContactUs />} />
          <Route path="/Policy" element={<Policy />} />
          <Route path="/WebTechMembers" element={<WebTechMembers />} />
          <Route path="/Members" element={<PublicPeople Fallback={Members}/>} />
          <Route path="/M17" element={<PublicPeople batch={2017} Fallback={M17}/>} />
          <Route path="/M18" element={<PublicPeople batch={2018} Fallback={M18}/>} />
          <Route path="/M19" element={<PublicPeople batch={2019} Fallback={M19}/>} />
          <Route path="/M20" element={<PublicPeople batch={2020} Fallback={M20}/>} />
          <Route path="/M21" element={<PublicPeople batch={2021} Fallback={M21}/>} />
          <Route path="/M22" element={<PublicPeople batch={2022} Fallback={M22}/>} />
          <Route path="/M23" element={<PublicPeople batch={2023} Fallback={M23}/>} />
          <Route path="/E19" element={<PublicEvents legacySession="2018-2019" Fallback={E19}/>} />
          <Route path="/E20" element={<PublicEvents legacySession="2019-20" Fallback={E20}/>} />
          <Route path="/E21" element={<PublicEvents legacySession="2020-21" Fallback={E21}/>} />
          <Route path="/E22" element={<PublicEvents legacySession="2021-22" Fallback={E22}/>} />
          <Route path="/E23" element={<PublicEvents legacySession="2022-23" Fallback={E23}/>} />
          <Route path="/E24" element={<PublicEvents legacySession="2023-24" Fallback={E24}/>} />
          <Route path="/E25" element={<PublicEvents legacySession="2024-25" Fallback={E25}/>} />
          <Route path="/E26" element={<PublicEvents legacySession="2025-26" Fallback={E26}/>} />
          <Route path="/verify" element={<PublicVerify/>}/>
        </Routes></Suspense>
        <Footer />
    </div>
  );
}
function Routelinkas(){return <BrowserRouter><Suspense fallback={<NssLoading label='Loading NSS workspace...'/>}><SiteRoutes/></Suspense></BrowserRouter>}

export default Routelinkas;

