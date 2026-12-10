import React, { useRef } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { EntranceCard } from "../components/EntranceCard";
import { useMode } from "../context/ModeContext";
import "./LandingPage.css";

const CATEGORIES = [
  { title: "Electronics", desc: "Cameras, speakers, projectors and more." },
  { title: "Tools", desc: "Borrow the tools you need for a job." },
  { title: "Home", desc: "Furniture, appliances and everyday things." },
  { title: "Outdoor", desc: "Equipment for weekends and small events." },
];

const RENTING_STEPS = [
  {
    num: "01",
    title: "Choose",
    desc: "Browse items and find one that suits your plans.",
  },
  {
    num: "02",
    title: "Request",
    desc: "Send a request to the person who listed it.",
  },
  {
    num: "03",
    title: "Use",
    desc: "Arrange pickup, use the item, and return it on time.",
  },
];

const LENDING_STEPS = [
  {
    num: "01",
    title: "List your item",
    desc: "Add photos, set your price and a refundable deposit.",
  },
  {
    num: "02",
    title: "Approve requests",
    desc: "Accept a request and hand the item over at pickup.",
  },
  {
    num: "03",
    title: "Get paid",
    desc: "Once the item is returned and checked, you receive the rent. The renter's deposit is refunded separately.",
  },
];

function LandingPage() {
  const { mode, setMode, toggleMode } = useMode();
  const isLending = mode === "lending";
  const animatedKeysRef = useRef(new Set());
  const steps = isLending ? LENDING_STEPS : RENTING_STEPS;

  return (
    <div className="landing-page">
      <Navbar />

      <div className="hero-wrapper">
        <section className="hero-section">
          <div className="hero-content">
            <p className="hero-kicker">Borrow locally. Share easily.</p>
            <h1>Useful things, close to home.</h1>
            <p className="hero-description">
              Lendly helps people rent the things they only need for a
              little while, from someone nearby.
            </p>
            <div className="hero-buttons">
              {!isLending && (
                <Link
                  to="/products"
                  className="primary-button"
                  onClick={() => setMode("renting")}
                >
                  Browse items
                </Link>
              )}
              {isLending && (
                <Link
                  to="/add-product"
                  className="primary-button"
                  onClick={() => setMode("lending")}
                >
                  List an item
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>

      <section className="categories-section">
        <div className="category-grid">
          {CATEGORIES.map((cat, idx) => (
            <EntranceCard
              key={cat.title}
              itemKey={`cat-${cat.title}`}
              index={idx}
              animatedKeysRef={animatedKeysRef}
            >
              <Link to="/products" className="category-card card">
                <h3>{cat.title}</h3>
                <p>{cat.desc}</p>
                <span className="more">View items &rarr;</span>
              </Link>
            </EntranceCard>
          ))}
        </div>
      </section>

      <section className="how-section">
        <div key={mode} className="how-mode-fade">
          <div className="section-heading">
            <h2>{isLending ? "How lending works" : "How renting works"}</h2>
            <p>
              {isLending
                ? "Share items you own, approve trusted renters, and earn from each booking."
                : "Find an item, agree on the details, and return it when you are done."}
            </p>
          </div>

          <div className="steps-grid">
            {steps.map((step, idx) => (
              <EntranceCard
                key={`${mode}-${step.num}`}
                itemKey={`step-${mode}-${step.num}`}
                index={idx}
                animatedKeysRef={animatedKeysRef}
              >
                <div className="step-card card">
                  <span className="step-badge">{step.num}</span>
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                </div>
              </EntranceCard>
            ))}
          </div>

          <p className="how-mode-switch-line">
            {isLending ? "Want to rent instead? " : "Want to lend instead? "}
            <button
              type="button"
              className="how-mode-switch-btn"
              onClick={toggleMode}
            >
              {isLending ? "Switch to Renting" : "Switch to Lending"}
            </button>
          </p>
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default LandingPage;
