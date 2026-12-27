import { useState } from "react";
import { BrandWordmark } from "../components/BrandWordmark";
import "./landing.css";

const orderSteps = [
  {
    id: "find",
    title: "Ask for a dish",
    description: "Tell Genie your craving, diet, and budget.",
  },
  {
    id: "review",
    title: "Review your cart",
    description: "Check the items, total, and ETA before confirming.",
  },
  {
    id: "track",
    title: "Follow your order",
    description: "See status updates from preparation to delivery.",
  },
] as const;

type OrderStep = (typeof orderSteps)[number]["id"];

function ExampleOrder({ step }: { step: OrderStep }) {
  return (
    <section
      id="order-walkthrough"
      className="landing-example"
      aria-label="Example order"
      aria-live="polite"
    >
      <div className="landing-example__header">
        <span>Example order</span>
        <span>Bengaluru</span>
      </div>

      <div key={step} className="landing-example__body">
        {step === "find" && (
          <>
            <blockquote>“Find a vegetarian South Indian dish under ₹400.”</blockquote>
            <div className="landing-example__line">
              <div>
                <h3>Mysore Masala Dosa</h3>
                <p>Chaat Hub 1</p>
              </div>
              <strong>₹343</strong>
            </div>
          </>
        )}

        {step === "review" && (
          <>
            <h3>Ready for your review</h3>
            <div className="landing-example__line">
              <p>1 × Mysore Masala Dosa</p>
              <strong>₹343</strong>
            </div>
            <p>Genie asks for your confirmation before placing the order.</p>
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
    </section>
  );
}

function OrderWalkthrough() {
  const [step, setStep] = useState<OrderStep>("find");

  return (
    <section
      className="landing-frame landing-flow"
      id="how-it-works"
      aria-labelledby="flow-heading"
    >
      <h2 id="flow-heading">From chat to checkout.</h2>
      <div className="landing-flow__grid">
        <ol className="landing-steps">
          {orderSteps.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="landing-step"
                aria-pressed={step === item.id}
                aria-controls="order-walkthrough"
                onClick={() => setStep(item.id)}
              >
                <span>
                  <strong>{item.title}</strong>
                  <span className="landing-step__description">{item.description}</span>
                </span>
                <span className="landing-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </li>
          ))}
        </ol>
        <ExampleOrder step={step} />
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
            <a href="#connect">MCP Access</a>
          </nav>
          <a className="landing-login" href="/login">
            Sign in{" "}
            <span className="landing-arrow" aria-hidden="true">
              ↗
            </span>
          </a>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="landing-frame landing-hero" aria-labelledby="landing-title">
          <div className="landing-hero__copy">
            <h1 id="landing-title">
              <span>Order food</span>
              <em>in your words.</em>
            </h1>
            <p>Find food that fits your diet and budget. Orders and delivery are simulated.</p>
            <div className="landing-hero__actions">
              <a className="landing-cta" href="/chat">
                Open Genie{" "}
                <span className="landing-arrow" aria-hidden="true">
                  →
                </span>
              </a>
              <a className="landing-link" href="/settings/mcp">
                Use your own assistant
              </a>
            </div>
          </div>
          <div className="landing-hero__media">
            <picture>
              <source media="(max-width: 700px)" srcSet="/landing/masala-dosa-small.webp" />
              <img
                src="/landing/masala-dosa.webp"
                width={1200}
                height={1097}
                alt="Golden masala dosa with sambar and coconut chutney"
                fetchPriority="high"
              />
            </picture>
          </div>
        </section>

        <dl className="landing-frame landing-facts" aria-label="Catalogue coverage">
          <div>
            <dt>Restaurants</dt>
            <dd>120</dd>
          </div>
          <div>
            <dt>Dishes</dt>
            <dd>3,000</dd>
          </div>
          <div>
            <dt>Supported cities</dt>
            <dd>6</dd>
          </div>
        </dl>

        <OrderWalkthrough />

        <section
          className="landing-frame landing-connect"
          id="connect"
          aria-labelledby="connect-heading"
        >
          <img
            src="/landing/kathi-rolls.webp"
            width={960}
            height={640}
            alt="Toasted kathi rolls with paneer and fresh herbs"
            loading="lazy"
            decoding="async"
          />
          <div className="landing-connect__copy">
            <h2 id="connect-heading">Use your own assistant.</h2>
            <p>
              Connect an MCP-compatible client with a personal token to use the same menu, cart, and
              order tools.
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
            <a className="landing-cta landing-cta--outline" href="/settings/mcp">
              Set up MCP access{" "}
              <span className="landing-arrow" aria-hidden="true">
                →
              </span>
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
          <p>Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, and Pune</p>
        </div>
      </footer>
    </div>
  );
}
