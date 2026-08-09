// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "../src/App";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("interface du Lab", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  it("affiche les fonctions visibles du snapshot", async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));
    expect(container.textContent).toContain("Waar Engine Lab");
    expect(container.textContent).toContain("Matrice de contres");
    expect(container.textContent).toContain("Comparaison A/B");
    expect(container.textContent).toContain("Exporter JSON");
    expect(container.textContent).toContain("Importer");
    await act(async () => root.unmount());
  });

  it("exécute le Monte-Carlo depuis l'interface", async () => {
    const root = createRoot(container);
    await act(async () => root.render(<App />));
    const runButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Lancer le test");
    expect(runButton).toBeDefined();
    await act(async () => {
      runButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(container.textContent).toContain("Victoires A");
    expect(container.textContent).toContain("Coût net A");
    await act(async () => root.unmount());
  });
});
