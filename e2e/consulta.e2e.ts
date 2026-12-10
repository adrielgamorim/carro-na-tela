import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

// The Consulta, from the FIPE selects to the comparison table. The FIPE API is
// simulated (the proxy would spend the .env keys): a small made-up catalog of
// two brands, answered by path like server/fipe-proxy.ts would.

const references = [
  { code: "340", month: "dezembro de 2026" },
  { code: "339", month: "novembro de 2026" },
];

const brands = [
  { code: "59", name: "VW - VolksWagen" },
  { code: "23", name: "GM - Chevrolet" },
];

const models: Record<string, { code: string; name: string; codeFipe: string; price: string }[]> = {
  "59": [
    { code: "5940", name: "Polo Highline 1.0 TSI Flex 12V Aut.", codeFipe: "005340-6", price: "R$ 98.765,00" },
    { code: "5941", name: "Polo Track 1.0 Flex 12V 5p", codeFipe: "005341-4", price: "R$ 81.234,00" },
  ],
  "23": [{ code: "8000", name: "Onix HATCH LT 1.0 12V Flex 5p Mec.", codeFipe: "004501-2", price: "R$ 76.500,00" }],
};

const years = [
  { code: "2024-1", name: "2024 Gasolina" },
  { code: "2023-1", name: "2023 Gasolina" },
];

function findModel(brand: string, code: string) {
  return models[brand]?.find((model) => model.code === code);
}

/** Answers /api/fipe/… from the tables above; anything else is a 404. */
async function simulateFipe(page: Page) {
  const requests: string[] = [];
  await page.route("**/api/fipe/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/fipe/, "");
    requests.push(`${path}${url.search}`);
    const json = (body: unknown) => route.fulfill({ json: body });
    let match: RegExpMatchArray | null;
    if (path === "/references") return json(references);
    if (path === "/cars/brands") return json(brands);
    if ((match = path.match(/^\/cars\/brands\/(\d+)\/models$/))) {
      return json((models[match[1]!] ?? []).map(({ code, name }) => ({ code, name })));
    }
    if (/^\/cars\/brands\/\d+\/years$/.test(path) || /^\/cars\/brands\/\d+\/models\/\d+\/years$/.test(path)) {
      return json(years);
    }
    if ((match = path.match(/^\/cars\/brands\/(\d+)\/years\/[^/]+\/models$/))) {
      return json((models[match[1]!] ?? []).map(({ code, name }) => ({ code, name })));
    }
    if ((match = path.match(/^\/cars\/brands\/(\d+)\/models\/(\d+)\/years\/(\d+)-\d$/))) {
      const model = findModel(match[1]!, match[2]!);
      if (!model) return route.fulfill({ status: 404, json: { error: "Veículo não encontrado" } });
      const brand = brands.find((item) => item.code === match![1])!;
      return json({
        brand: brand.name,
        model: model.name,
        codeFipe: model.codeFipe,
        fuel: "Gasolina",
        fuelAcronym: "G",
        modelYear: Number(match[3]),
        price: model.price,
        referenceMonth: references[0]!.month,
      });
    }
    if (/\/history$/.test(path)) {
      return json({ priceHistory: [{ month: references[1]!.month, price: "R$ 97.000,00", reference: "339" }] });
    }
    return route.fulfill({ status: 404, json: { error: "Rota não permitida" } });
  });
  return requests;
}

/** Brand → line → exact model → year: the vehicle comes up in the results. */
async function consult(page: Page, brand: string, family: string, model: string, year: string) {
  const panel = page.getByRole("region", { name: "Encontre seu veículo" });
  await panel.getByRole("combobox", { name: "Marca" }).selectOption({ label: brand });
  await panel.getByRole("combobox", { name: "Linha / família" }).selectOption({ label: family });
  await panel.getByRole("combobox", { name: "Modelo exato" }).selectOption({ label: model });
  await panel.getByRole("combobox", { name: "Ano / versão" }).selectOption({ label: year });
}

test("consults two cars and compares them", async ({ page }) => {
  const requests = await simulateFipe(page);
  await page.goto("/?view=consulta");

  // The latest reference month comes selected.
  await expect(page.getByRole("combobox", { name: "Mês de referência FIPE" })).toHaveValue("340");

  await consult(page, "VW - VolksWagen", "Polo", "Polo Highline 1.0 TSI Flex 12V Aut.", "2024 Gasolina");
  const results = page.getByRole("region", { name: "Veículos consultados" });
  await expect(results.getByRole("heading", { name: "Polo Highline 1.0 TSI Flex 12V Aut." })).toBeVisible();
  await expect(results.getByText("R$ 98.765,00").first()).toBeVisible();

  await consult(page, "GM - Chevrolet", "Onix", "Onix HATCH LT 1.0 12V Flex 5p Mec.", "2024 Gasolina");
  await expect(results.getByRole("heading", { name: "Onix HATCH LT 1.0 12V Flex 5p Mec." })).toBeVisible();

  // Every call carried the selected reference.
  const calls = requests.filter((path) => path !== "/references");
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every((path) => path.includes("reference=340"))).toBe(true);

  await results.getByRole("button", { name: "Adicionar VW - VolksWagen Polo Highline 1.0 TSI Flex 12V Aut. à comparação" }).click();
  await results.getByRole("button", { name: "Adicionar GM - Chevrolet Onix HATCH LT 1.0 12V Flex 5p Mec. à comparação" }).click();

  const comparison = page.getByRole("complementary", { name: /Comparador/ });
  await expect(comparison.getByRole("heading", { name: /Comparador\s*2\/4/ })).toBeVisible();
  // The cheaper one and the difference between them.
  await expect(comparison.getByText("R$ 76.500,00").first()).toBeVisible();
  await expect(comparison.getByText(/R\$\s*22\.265/)).toBeVisible();

  await comparison.getByRole("button", { name: "Ver tabela comparativa" }).click();
  const table = page.getByRole("heading", { name: "Comparação lado a lado" });
  // The table is a lazy chunk: on a dev server just started, Vite may still be
  // transforming it.
  await expect(table).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Fechar comparação" }).click();
  await expect(table).toBeHidden();

  // Taking one out leaves the other.
  await comparison.getByRole("button", { name: "Remover VW - VolksWagen Polo Highline 1.0 TSI Flex 12V Aut." }).click();
  await expect(comparison.getByRole("heading", { name: /Comparador\s*1\/4/ })).toBeVisible();
});

test("shows an error when the FIPE is down, and loads after a retry", async ({ page }) => {
  // The fixture answers 503 to every FIPE call; the simulation comes in later.
  await page.goto("/?view=consulta");
  const alert = page.getByRole("alert").filter({ hasText: "Não foi possível carregar" });
  await expect(alert).toBeVisible();

  await simulateFipe(page);
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("combobox", { name: "Mês de referência FIPE" })).toHaveValue("340");
  await expect(alert).toBeHidden();
});
