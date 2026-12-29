import React from 'react';
import './About.css';
import {Link} from 'react-router-dom';
export default function Miniabout(){return <section className="miniabu"><div className="containerA"><div className="super-inner"><h3>ABOUT US</h3><p>The National Service Scheme (NSS) is a Central Sector Scheme of Government of India, Ministry of Youth Affairs &amp; Sports. NSS B.I.T Sindri provides a diversified and integrated platform wherein students can engage in social activities apart from their academics. It intends to impart life skills, team spirit and social wellbeing in the students. It inculcates the idea of community development via collateral efforts of selfless volunteers.</p><Link className="nss-primary-link nss-about-more" to="/AboutPage">Read more</Link></div></div></section>}
