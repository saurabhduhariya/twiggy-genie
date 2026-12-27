import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell } from "../app/AppShell";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  Textarea,
} from "./index";

describe("R1 UI primitives", () => {
  it("renders Button variants, disabled and loading states accessibly", () => {
    const html = renderToStaticMarkup(
      <Button variant="primary" loading loadingLabel="Working…">
        Submit
      </Button>,
    );
    expect(html).toContain("disabled");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Working…");

    const destructive = renderToStaticMarkup(<Button variant="destructive">Cancel order</Button>);
    expect(destructive).toContain("Cancel order");
    expect(destructive).toContain('type="button"');
  });

  it("renders IconButton with an accessible name", () => {
    const html = renderToStaticMarkup(
      <IconButton label="Close panel">
        <span>×</span>
      </IconButton>,
    );
    expect(html).toContain('aria-label="Close panel"');
  });

  it("associates Input and Textarea labels, hints and errors via ARIA", () => {
    const inputHtml = renderToStaticMarkup(
      <Input
        id="budget-field"
        label="Budget cap"
        hint="Optional rupee limit"
        error="Enter a positive amount"
      />,
    );
    expect(inputHtml).toContain('for="budget-field"');
    expect(inputHtml).toContain('id="budget-field"');
    expect(inputHtml).toContain('aria-invalid="true"');
    expect(inputHtml).toContain('aria-describedby="budget-field-error budget-field-hint"');
    expect(inputHtml).toContain('role="alert"');

    const areaHtml = renderToStaticMarkup(
      <Textarea id="notes-field" label="Delivery instructions" hint="Gate code or landmark" />,
    );
    expect(areaHtml).toContain('for="notes-field"');
    expect(areaHtml).toContain('aria-describedby="notes-field-hint"');
  });

  it("uses appropriate ARIA live roles for Alert and State components", () => {
    const info = renderToStaticMarkup(
      <Alert tone="info" title="Notice">
        Hello
      </Alert>,
    );
    expect(info).toContain('role="status"');
    expect(info).toContain("Notice");

    const error = renderToStaticMarkup(<Alert tone="error">Failed</Alert>);
    expect(error).toContain('role="alert"');

    const loading = renderToStaticMarkup(<LoadingState label="Fetching menu…" lines={2} />);
    expect(loading).toContain('role="status"');
    expect(loading).toContain("Fetching menu…");

    const empty = renderToStaticMarkup(
      <EmptyState title="Empty cart" description="Add a dish to begin." />,
    );
    expect(empty).toContain("Empty cart");

    const errState = renderToStaticMarkup(
      <ErrorState title="Unavailable" description="Try again later." />,
    );
    expect(errState).toContain('role="alert"');
    expect(errState).toContain("Unavailable");

    const badge = renderToStaticMarkup(<Badge tone="saffron">Development mock</Badge>);
    expect(badge).toContain("Development mock");
  });
});

describe("R1 AppShell landmarks and navigation", () => {
  it("renders semantic landmarks, skip link, active Genie route, and disabled upcoming routes", () => {
    const html = renderToStaticMarkup(
      <AppShell
        activeRoute="chat"
        locationLabel="Bengaluru"
        locationDetail="Home"
        modeBadge="Development mock"
        cartPanel={<div>Cart content</div>}
      >
        <h1>Twiggy Genie</h1>
      </AppShell>,
    );
    expect(html).toContain('href="#main-content"');
    expect(html).toContain("<header");
    expect(html).toContain('aria-label="Primary"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('<main id="main-content"');
    expect(html).not.toContain('aria-label="Order cart"');
    expect(html).toContain('aria-label="Open cart"');
    expect(html).toContain("Bengaluru");
    expect(html).toContain("Development mock");
  });
});
