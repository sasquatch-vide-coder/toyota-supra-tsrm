"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play, Search } from "lucide-react";
import { MODELS, shortName } from "@/lib/models";

const slides = [...MODELS].reverse();
const slideDuration = 5000;

export default function GarageHero() {
  const [slide, setSlide] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const car = slide === null ? null : slides[slide];

  // Pick on the client so the static homepage gets a fresh start on every load.
  useEffect(() => {
    setSlide(Math.floor(Math.random() * slides.length));
  }, []);

  useEffect(() => {
    if (!playing || slide === null) return;
    const timer = window.setTimeout(() => setSlide((slide + 1) % slides.length), slideDuration);
    return () => window.clearTimeout(timer);
  }, [playing, slide]);

  function move(by: number) {
    setSlide(i => ((i ?? 0) + by + slides.length) % slides.length);
  }

  return (
    <section className="hero" aria-label="Supra manuals">
      <div className="hero-photos" aria-busy={slide === null}>
        {slides.map((model, index) => (
          <div key={model.id} className="hero-photo" data-model={model.id} aria-hidden={index !== slide}>
            <Image src={`/workshop/${model.id}-hero.webp`} alt={`Toyota ${model.name} in the workshop`}
              fill unoptimized loading="eager" fetchPriority={index === slide ? "high" : "auto"} />
          </div>
        ))}
      </div>
      <div className="wrap hero-inner">
        <div className="hero-copy">
          <p className="eyebrow">Toyota factory service manuals</p>
          <h1 className="display">Supra <em>Manuals</em></h1>
          <p className="intro">Factory repair procedures, torque specs, and wiring diagrams for your MK2, MK3, or MK4 Toyota Supra.</p>
          <form className="hero-search" role="search" action="/search">
            <Search aria-hidden size={22} />
            <input type="search" name="q" maxLength={160} aria-label="Search all manuals" placeholder="Search all manuals…" />
            <button className="primary">Search <ArrowRight size={18} /></button>
          </form>
          <div className="queries">
            <span>Popular</span>
            {["Timing belt", "Head gasket", "Oil pressure"].map(term => (
              <Link key={term} href={`/search?q=${encodeURIComponent(term)}`}>{term}</Link>
            ))}
          </div>
        </div>
        {car && (
          <div className="slide-controls">
            <Link href={`/${car.id}`} aria-live={playing ? "off" : "polite"}>{shortName(car)} <span>/</span> {car.generation}</Link>
            <button className="icon-btn" aria-label="Previous Supra" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
            <button className="icon-btn" aria-label={playing ? "Pause slideshow" : "Play slideshow"} onClick={() => setPlaying(p => !p)}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button className="icon-btn" aria-label="Next Supra" onClick={() => move(1)}><ChevronRight size={18} /></button>
          </div>
        )}
      </div>
    </section>
  );
}
