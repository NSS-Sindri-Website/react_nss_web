import React from 'react';
import {render,screen,fireEvent,act,cleanup} from '@testing-library/react';
import '@testing-library/jest-dom';
import {HeroSlideshow} from './NssPublic';
jest.mock('./nssClient',()=>({api:jest.fn(),imageUrl:(u,w)=>u+'?w='+w,today:()=>'',portraitStyle:()=>({}),peekApi:()=>undefined,subscribePublic:()=>()=>{}}),{virtual:true});
jest.mock('react-router-dom',()=>({Link:()=>null}),{virtual:true});
jest.mock('./NssLoading',()=>()=>null,{virtual:true});
jest.mock('./NssAdmin.css',()=>({}),{virtual:true});
const slides=[{id:'1',photoUrl:'/a.webp',caption:'A',duration:3,animation:'fade'},{id:'2',photoUrl:'/b.webp',caption:'B',duration:3,animation:'slide'},{id:'3',photoUrl:'/c.webp',caption:'C',duration:3,animation:'none'}];
const imgs=container=>Array.from(container.querySelectorAll('img'));
const showing=container=>container.querySelector('.nss-hero-current img');
const previous=container=>container.querySelector('.nss-hero-previous img');
const advance=ms=>act(()=>{jest.advanceTimersByTime(ms)});
beforeEach(()=>{jest.useFakeTimers();window.matchMedia=jest.fn(()=>({matches:false,addEventListener:jest.fn(),removeEventListener:jest.fn()}));});
afterEach(()=>{cleanup();jest.useRealTimers();});
test('keeps old image and dot until pending target loads, then layered smooth slide',()=>{
 const {container}=render(<HeroSlideshow rows={slides}/>);
 const [a,b]=imgs(container);expect(imgs(container)).toHaveLength(3);expect(showing(container)).toBe(a);
 expect(a.parentElement).not.toHaveClass('nss-hero-enter-fade');fireEvent.load(a);
 advance(3000);expect(showing(container)).toBe(a);expect(screen.getByLabelText('Show image 1')).toHaveAttribute('aria-current','true');
 fireEvent.load(b);expect(showing(container)).toBe(b);expect(previous(container)).toBe(a);expect(b.parentElement).toHaveClass('nss-hero-enter-slide');expect(a.parentElement.style.visibility).toBe('visible');expect(screen.getByLabelText('Show image 2')).toHaveAttribute('aria-current','true');
 advance(650);expect(previous(container)).toBe(a);advance(50);expect(previous(container)).toBeNull();expect(a.parentElement.style.visibility).toBe('hidden');
});
test('manual navigation while transition in progress queues newest slide; none is instant after ready',()=>{
 const {container}=render(<HeroSlideshow rows={slides}/>);const [a,b,c]=imgs(container);for(const img of [a,b,c])fireEvent.load(img);
 fireEvent.click(screen.getByLabelText('Show image 2'));expect(previous(container)).toBe(a);fireEvent.click(screen.getByLabelText('Show image 3'));expect(showing(container)).toBe(b);
 advance(700);expect(showing(container)).toBe(c);expect(previous(container)).toBeNull();expect(c.parentElement).not.toHaveClass('nss-hero-enter-none');
});
test('reduced motion suppresses auto and all animations while keeping manual selection',()=>{
 window.matchMedia=jest.fn(()=>({matches:true,addEventListener:jest.fn(),removeEventListener:jest.fn()}));const {container}=render(<HeroSlideshow rows={slides}/>);const [a,b]=imgs(container);fireEvent.load(a);fireEvent.load(b);
 advance(9000);expect(showing(container)).toBe(a);fireEvent.click(screen.getByLabelText('Show image 2'));expect(showing(container)).toBe(b);expect(previous(container)).toBeNull();expect(b.parentElement).not.toHaveClass('nss-hero-enter-slide');
});
test('explicit autoScroll false holds current slide; original fallback never blanks the hero',()=>{
 const {container}=render(<HeroSlideshow rows={[{...slides[0],autoScroll:false},slides[1],slides[2]]}/>);const [a,b,c]=imgs(container);fireEvent.load(a);fireEvent.load(c);advance(9000);expect(showing(container)).toBe(a);
 fireEvent.click(screen.getByLabelText('Show image 2'));fireEvent.error(b);expect(b).toHaveAttribute('src','/b.webp');fireEvent.error(b);expect(showing(container)).toBe(a);fireEvent.click(screen.getByLabelText('Show image 3'));expect(showing(container)).toBe(c);
});
test('live refresh preserves visible keyed image across reorder; replacing photo waits for new loaded layer',()=>{
 const {container,rerender}=render(<HeroSlideshow rows={slides}/>);const [a,b,c]=imgs(container);fireEvent.load(a);fireEvent.load(b);fireEvent.load(c);fireEvent.click(screen.getByLabelText('Show image 2'));advance(700);
 rerender(<HeroSlideshow rows={[slides[2],slides[1],slides[0]]}/>);expect(showing(container)).toBe(b);expect(screen.getByLabelText('Show image 2')).toHaveAttribute('aria-current','true');
 rerender(<HeroSlideshow rows={[slides[0],{...slides[1],photoUrl:'/b-new.webp'},slides[2]]}/>);expect(showing(container)).toBe(a);expect(imgs(container)).toHaveLength(3);expect(imgs(container)[1]).not.toBe(b);
});
test('empty and single slide remain stable, no animation or dots',()=>{
 const {container,rerender}=render(<HeroSlideshow rows={[]}/>);expect(container.querySelector('.nss-hero-media')).toBeNull();
 rerender(<HeroSlideshow rows={[slides[0]]}/>);const [a]=imgs(container);expect(showing(container)).toBe(a);expect(screen.queryByLabelText('Show image 1')).not.toBeInTheDocument();advance(9000);expect(showing(container)).toBe(a);
});
