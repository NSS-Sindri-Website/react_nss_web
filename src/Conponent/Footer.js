import React from "react";
import "./footer.css";
// import { Link } from "react-router-dom";
import {
  FaFacebook,
  FaTelegramPlane,
  FaInstagram,
  FaYoutube,
} from "react-icons/fa";
const Footer = () => {
  return (
    <>
      <footer>
        <div className="container">
          <div className="row">
            <div className="col-12 col-lg-10 "></div>
            <div className="row">
              <div className="col-12 col-lg-2 foot ">
                <h2>
                  NSS BIT SINDRI
                  <br />
                  NOT ME BUT YOU
                </h2>

                {/* <h2>Links</h2>
                <ul className="lit">
                  <li>
                    <Link className="linkcolor" as={Link} to="/">
                      Home
                    </Link>
                  </li>
                  <li>
                    <Link
                      className="linkcolor"
                      as={Link}
                      to="/Eventdiscription"
                    >
                      Events
                    </Link>
                  </li>
                  <li>
                    <Link className="linkcolor" as={Link} to="/GalleryFullPage">
                      Gallery
                    </Link>
                  </li>
                </ul> */}
              </div>

              <div className="col-12 col-lg-6 foot">
                <h2>
                  “The best way to find yourself is to lose yourself in the
                  service of others.”- Mahatma Gandhi"
                </h2>
                {/* <h2>More</h2>
                <ul className="lit">
                  <li>
                    <Link className="linkcolor" as={Link} to="/M19">
                      Members
                    </Link>
                  </li>
                  <li>
                    <Link className="linkcolor" as={Link} to="/ContactUs">
                      contact Us
                    </Link>
                  </li>
                  <li>
                    <Link className="linkcolor" as={Link} to="/AboutPage">
                      About Us
                    </Link>
                  </li>
                </ul> */}
              </div>
              <div className="col-12 col-lg-4 foot">
                <h2>Follow</h2>
                <div className="row">
                  <div className="col-3 social ">
                    <a href="https://www.facebook.com/bitsnss/" target="_blank" rel="noopener noreferrer">
                      <FaFacebook size="2.9rem" color="white" />
                    </a>
                  </div>
                  <div className="col-3 social">
                    <a href="https://t.me/nssbitsindri" target="_blank" rel="noopener noreferrer">
                      <FaTelegramPlane size="3rem" color="white" />
                    </a>
                  </div>
                  <div className="col-3 social">
                    <a href="https://www.instagram.com/nssbitsindri/" target="_blank" rel="noopener noreferrer">
                      <FaInstagram size="3rem" color="white" />
                    </a>
                  </div>
                  <div className="col-3 social">
                    <a href="https://www.youtube.com/channel/UC7dOKpb4htlwViLRfHdH8Vw" target="_blank" rel="noopener noreferrer">
                      <FaYoutube size="3rem" color="white" />
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="nss-footer-map"><h2>Find us</h2><p>Administrative Building, BIT Sindri, Dhanbad, Jharkhand</p><iframe title="BIT Sindri Administrative Building location" src="https://maps.google.com/maps?q=BIT%20Sindri%20Administrative%20Building%2C%20Dhanbad%2C%20Jharkhand&t=&z=16&ie=UTF8&iwloc=&output=embed" loading="lazy" referrerPolicy="no-referrer-when-downgrade"/><a href="https://www.google.com/maps/search/?api=1&query=BIT%20Sindri%20Administrative%20Building%2C%20Dhanbad" target="_blank" rel="noopener noreferrer">Open in Google Maps</a></div>
            <div className="mt-5"><p className="text-center copy">&copy; 2018-{new Date().getFullYear()+(new Date().getMonth()>=3?1:0)} NSS BIT SINDRI. All rights reserved.</p></div>
          </div>
        </div>
      </footer>
    </>
  );
};

export default Footer;

