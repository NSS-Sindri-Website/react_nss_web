import React from "react";
import Home from "./Conponent/Homecompo";
import { BrowserRouter, Route, Routes, useLocation, Navigate } from "react-router-dom";
import NssAdmin from './NssAdmin';
import {PublicPeople,PublicEvents,PublicGallery,PublicVerify} from './NssPublic';
import AboutPage from "./Conponent/AboutPage";
import Eventsdiscription from "./Conponent/Eventsdiscription";
import GalleryFullPage from "./GalleryFullPage";
import TermAndCondition from "./TermAndCondition";
import ContactUs from "./ContactUs";
import Navbar from "./Conponent/Navbar";

import Policy from "./Conponent/Policy";
import WebTechMembers from "./Conponent/WebTechMembers";
import Members from "./Conponent/Members";
import Footer from "./Conponent/Footer";
import M17 from "./Conponent/M17";
import M18 from "./Conponent/M18";
import M19 from "./Conponent/M19";
import M20 from "./Conponent/M20";
import M21 from "./Conponent/M21";
import M22 from "./Conponent/M22";
import M23 from "./Conponent/M23";
import E19 from "./Conponent/E19";
import E20 from "./Conponent/E20";
import E21 from "./Conponent/E21";
import E22 from "./Conponent/E22";
import E23 from "./Conponent/E23";
import E24 from "./Conponent/E24";
import E25 from "./Conponent/E25";
import E26 from "./Conponent/E26";
function SiteRoutes() {
  const location=useLocation();
  if(location.pathname==='/admin')return <Navigate to="/nss-admin" replace/>;
  if(location.pathname==='/nss-admin'||location.pathname.startsWith('/nss-admin/'))return <NssAdmin key="admin" portal="admin"/>
  if(location.pathname==='/nss-user'||location.pathname.startsWith('/nss-user/'))return <NssAdmin key="user" portal="user"/>;
  return (
    <div>
        <Navbar />
        <Routes>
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
        </Routes>
        <Footer />
    </div>
  );
}
function Routelinkas(){return <BrowserRouter><SiteRoutes/></BrowserRouter>}

export default Routelinkas;

