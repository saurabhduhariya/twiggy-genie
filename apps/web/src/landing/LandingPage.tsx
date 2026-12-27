import { useState } from "react";
import { BrandWordmark } from "../components/BrandWordmark";
import { ArrowIcon, BrandMark, MapPinIcon, ReceiptIcon } from "../components/Icons";
import { EditorialPhoto } from "./EditorialPhoto";
import { BrushLine, KitchenSeal, MenuIllustration } from "./MenuArt";
import "./landing.css";

const orderSteps = [
  {
    id: "find",
    title: "Ask for a dish",
    description: "Type or say what you want and how much to spend.",
    next: "Preview the cart",
  },
  {
    id: "review",
    title: "Review your cart",
    description: "Check the total and arrival time before you confirm.",
    next: "Preview tracking",
  },
  {
    id: "track",
    title: "Follow your order",
    description: "See each update from the kitchen to your door.",
    next: "Start again",
  },
] as const;

type OrderStep = (typeof orderSteps)[number]["id"];

// A single public example based on D0001 at R001. No chat session or order is created.
const example = {
  request: "A spicy veg dish under ₹400?",
  dish: "Mysore Masala Dosa",
  price: "₹343",
  restaurant: "Chaat Hub 1",
  city: "Bengaluru",
};

function Hero() {
  return (
    <section className="landing-frame landing-hero" aria-labelledby="landing-title">
      <div className="landing-hero__copy">
        <p className="menu-label">Your AI food assistant</p>
        <h1 id="landing-title">
          Order food{" "}
          <em>
            in your{" "}
            <span className="underlined-word">
              words.
              <BrushLine />
            </span>
          </em>
        </h1>
        <p className="landing-intro">
          Tell Genie what you’re craving. It finds dishes that fit your diet and budget.
        </p>
        <div className="landing-hero__actions">
          <a className="landing-cta" href="/chat">
            Open Genie <ArrowIcon className="landing-arrow" />
          </a>
          <a className="landing-link" href="/settings/mcp">
            Connect your AI <ArrowIcon size={18} className="landing-arrow diagonal" />
          </a>
        </div>
        <p className="simulation-note">
          <ReceiptIcon size={16} /> Orders and delivery are simulated.
        </p>
      </div>
      <div className="landing-snapshot">
        <EditorialPhoto placement="hero" />
        <KitchenSeal />
        <a className="sample-chat" href="#how-it-works">
          <span className="sr-only">See how this example works. </span>
          <span className="sample-chat__question">{example.request}</span>
          <span className="sample-chat__answer">
            <BrandMark size={26} />
            {example.dish}
            <strong>{example.price}</strong>
            <ArrowIcon size={18} className="landing-arrow" />
          </span>
        </a>
      </div>
    </section>
  );
}

function Coverage() {
  return (
    <div className="landing-band">
      <dl className="landing-frame landing-facts" aria-label="Catalogue coverage">
        <div>
          <dt>
            <MenuIllustration name="restaurant" />
            Restaurants
          </dt>
          <dd>120</dd>
        </div>
        <div>
          <dt>
            <MenuIllustration name="dish" />
            Dishes
          </dt>
          <dd>3,000</dd>
        </div>
        <div>
          <dt>
            <MenuIllustration name="city" />
            Cities
          </dt>
          <dd>6</dd>
        </div>
      </dl>
    </div>
  );
}

function ExampleOrder({ step }: { step: OrderStep }) {
  return (
    <div key={step} className="landing-example__body">
      {step === "find" && (
        <>
          <blockquote>“{example.request}”</blockquote>
          <div className="landing-example__line">
            <h3>{example.dish}</h3>
            <strong>{example.price}</strong>
          </div>
          <p>{example.restaurant} · Vegetarian · Spice&nbsp;4/5</p>
        </>
      )}
      {step === "review" && (
        <>
          <h3>Ready for your review</h3>
          <p>1 × {example.dish}</p>
          <div className="landing-example__line">
            <strong>Total</strong>
            <strong>{example.price}</strong>
          </div>
          <p>Genie waits for your confirmation.</p>
        </>
      )}
      {step === "track" && (
        <>
          <h3>Preparing your food</h3>
          <ol className="landing-example__status">
            <li>Placed</li>
            <li>Accepted</li>
            <li aria-current="step">Preparing</li>
            <li>Out for delivery</li>
            <li>Delivered</li>
          </ol>
        </>
      )}
    </div>
  );
}

function OrderWalkthrough() {
  const [index, setIndex] = useState(0);
  const step = orderSteps[index] ?? orderSteps[0];
  return (
    <section
      className="landing-frame landing-flow"
      id="how-it-works"
      aria-labelledby="flow-heading"
    >
      <div>
        <p className="menu-label">How it works</p>
        <h2 id="flow-heading">
          From chat to <em>checkout.</em>
        </h2>
        <ol className="landing-steps">
          {orderSteps.map((item, position) => (
            <li key={item.id}>
              <button
                type="button"
                className="landing-step"
                aria-pressed={step.id === item.id}
                aria-controls="order-walkthrough"
                onClick={() => setIndex(position)}
              >
                <span className="landing-step__number" aria-hidden="true">
                  {position + 1}
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <span className="landing-step__description">{item.description}</span>
                </span>
                <ArrowIcon className="landing-arrow" />
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="landing-ticket">
        <section id="order-walkthrough" className="landing-example" aria-label="Example order">
          <div className="landing-example__header">
            <span>Example order</span>
            <span>
              <MapPinIcon size={16} /> {example.city}
            </span>
          </div>
          <div aria-live="polite" aria-atomic="true">
            <ExampleOrder step={step.id} />
          </div>
          <button
            type="button"
            className="landing-next"
            onClick={() => setIndex((index + 1) % orderSteps.length)}
          >
            {step.next} <ArrowIcon className="landing-arrow" />
          </button>
        </section>
      </div>
    </section>
  );
}

export function LandingPage() {
  return (
    <div className="landing" id="top">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="landing-header">
        <div className="landing-frame landing-header__inner">
          <a className="landing-brand" href="/" aria-label="Twiggy Genie home">
            <BrandWordmark />
          </a>
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#connect">MCP access</a>
          </nav>
          <a className="landing-login" href="/login">
            Sign in <ArrowIcon size={18} className="landing-arrow diagonal" />
          </a>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <Hero />
        <Coverage />
        <OrderWalkthrough />
        <section
          className="landing-frame landing-connect"
          id="connect"
          aria-labelledby="connect-heading"
        >
          <EditorialPhoto placement="connect" />
          <div className="landing-connect__copy">
            <p className="menu-label">MCP access</p>
            <h2 id="connect-heading">
              Use your <em>own assistant.</em>
            </h2>
            <p className="landing-intro">
              Start a cart in Genie and pick it up in your preferred assistant. Connect an
              MCP-compatible client with a personal token to use the same menu, cart and orders.
            </p>
            <dl className="landing-endpoint">
              <div>
                <dt>Endpoint</dt>
                <dd>
                  <code>/mcp</code>
                </dd>
              </div>
              <div>
                <dt>Transport</dt>
                <dd>Streamable HTTP</dd>
              </div>
            </dl>
            <a className="landing-cta" href="/settings/mcp">
              Set up MCP access <ArrowIcon className="landing-arrow" />
            </a>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-frame landing-footer__inner">
          <a className="landing-brand" href="#top" aria-label="Twiggy Genie, back to top">
            <BrandWordmark compact />
          </a>
          <p>Checkout and delivery are simulated.</p>
          <p>Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune</p>
        </div>
      </footer>
    </div>
  );
}
