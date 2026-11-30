import { describe, expect, it } from "vitest";
import { findFallback, findMotorcycleFallback, motorcycleLine, motorcycleTitleFits, titleFits } from "./fallback.ts";

describe("titleFits", () => {
  it("needs the brand and the line's telling word", () => {
    expect(titleFits("Fiat Punto", "Fiat", "Punto")).toBe(true);
    expect(titleFits("Fiat Siena", "Fiat", "Grand Siena")).toBe(true);
    expect(titleFits("Volkswagen Gol", "VW - VolksWagen", "Gol")).toBe(true);
    expect(titleFits("Citroen Basalt Turbo 200 Shine 2025.jpg", "Citroën", "BASALT")).toBe(true);
    // The search drifts to another model, or finds the brand inside a word.
    expect(titleFits("JAC Refine S2", "JAC", "T40")).toBe(false);
    expect(titleFits("Brampton Classic", "RAM", "Classic")).toBe(false);
    expect(titleFits("Fiat Uno", "Fiat", "Punto")).toBe(false);
  });
});

/** Fake Wikimedia APIs: search hits, summaries and file credits by URL. */
function fakeApis(pages: { pt?: string[]; en?: string[]; commons?: string[]; summaryImage?: string }) {
  const urls: string[] = [];
  const getJson = async <T,>(url: string): Promise<T> => {
    urls.push(url);
    const host = new URL(url).hostname;
    const params = new URL(url).searchParams;
    if (url.includes("/page/summary/")) {
      const title = decodeURIComponent(url.split("/page/summary/")[1] ?? "").replace(/_/g, " ");
      return {
        type: "standard",
        title,
        extract: `O ${title} é um automóvel. Foi vendido no Brasil.`,
        originalimage: { source: `https://upload.wikimedia.org/x/${pages.summaryImage ?? "Car.jpg"}` },
        content_urls: { desktop: { page: `https://${host}/wiki/${title}` } },
      } as T;
    }
    if (params.get("prop") === "imageinfo") {
      return {
        query: {
          pages: [
            {
              imageinfo: [
                {
                  thumburl: "https://upload.wikimedia.org/thumb.jpg",
                  extmetadata: { Artist: { value: "<a>Fulano</a>" }, LicenseShortName: { value: "CC BY-SA 4.0" } },
                },
              ],
            },
          ],
        },
      } as T;
    }
    const hits = host.startsWith("pt.") ? pages.pt : host.startsWith("en.") ? pages.en : pages.commons;
    return { query: { search: (hits ?? []).map((title) => ({ title })) } } as T;
  };
  return { getJson, urls };
}

describe("findFallback", () => {
  it("takes the Portuguese article, with its picture credited", async () => {
    const { getJson } = fakeApis({ pt: ["Fiat Uno", "Fiat Punto"] });
    expect(await findFallback(getJson, "Fiat", "Punto")).toEqual({
      id: "wikipedia:pt:Fiat Punto",
      label: "Fiat Punto",
      description: "O Fiat Punto é um automóvel. Foi vendido no Brasil.",
      wikipedia: "https://pt.wikipedia.org/wiki/Fiat Punto",
      image: {
        thumb: "https://upload.wikimedia.org/thumb.jpg",
        page: "https://commons.wikimedia.org/wiki/File:Car.jpg",
        artist: "Fulano",
        license: "CC BY-SA 4.0",
      },
    });
  });

  it("falls back to English (picture only), then to Commons", async () => {
    const english = await findFallback(fakeApis({ en: ["Iveco Daily"] }).getJson, "IVECO", "DAILY");
    expect(english).toMatchObject({ id: "wikipedia:en:Iveco Daily", wikipedia: "https://en.wikipedia.org/wiki/Iveco Daily" });
    expect(english?.description).toBeUndefined();

    const commons = await findFallback(
      fakeApis({ commons: ["File:Logo Citroen.svg", "File:Citroen Basalt Shine 2025.jpg"] }).getJson,
      "Citroën",
      "BASALT",
    );
    expect(commons).toMatchObject({
      id: "commons:Citroen Basalt Shine 2025.jpg",
      label: "Citroën BASALT",
      image: { page: "https://commons.wikimedia.org/wiki/File:Citroen_Basalt_Shine_2025.jpg" },
    });
  });

  it("gives nothing when no title fits, or the article has only a logo", async () => {
    expect(await findFallback(fakeApis({ pt: ["JAC Refine S2"], commons: ["File:JAC Refine S2.jpg"] }).getJson, "JAC", "T40")).toBeNull();
    expect(await findFallback(fakeApis({ pt: ["Fiat Punto"], summaryImage: "Fiat logo.svg" }).getJson, "Fiat", "Punto")).toBeNull();
  });
});

describe("stricter fallback rules", () => {
  it("reads the file name of thumbnail URLs", async () => {
    const { commonsFileOf } = await import("./fallback.ts");
    expect(
      commonsFileOf(
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e2/2006_Fiat_Grande_Punto.jpg/3840px-2006_Fiat_Grande_Punto.jpg?utm_source=pt.wikipedia.org",
      ),
    ).toBe("2006_Fiat_Grande_Punto.jpg");
    expect(commonsFileOf("https://upload.wikimedia.org/wikipedia/commons/e/e2/Car%20front.jpg")).toBe("Car front.jpg");
  });

  it("refuses one-letter lines, generic words and brands that are common words", async () => {
    expect(titleFits("4 cilindros y museo BMW", "BMW", "M")).toBe(false);
    expect(titleFits("MG 4 X-Power", "MG", "4")).toBe(true);
    expect(titleFits("Mahindra XUV SUV", "Mahindra", "SUV")).toBe(false);
    const { getJson, urls } = fakeApis({ commons: ["File:Ebbesbourne Wake, The Cross.jpg"] });
    expect(await findFallback(getJson, "Wake", "Cross")).toBeNull();
    expect(await findFallback(getJson, "SERES", "SERES")).toBeNull();
    expect(urls).toEqual([]);
  });
});

describe("RAM on Commons", () => {
  it("uses Wikipedia for RAM but not Commons", async () => {
    const { getJson } = fakeApis({ commons: ["File:Amulet of a walking ram MET 17.194.2500.jpg"] });
    expect(await findFallback(getJson, "RAM", "2500")).toBeNull();
    expect((await findFallback(fakeApis({ en: ["Ram 1500"] }).getJson, "RAM", "1500"))?.id).toBe("wikipedia:en:Ram 1500");
  });
});

describe("hand-picked sources", () => {
  it("fetches the chosen article or file instead of searching", async () => {
    const titles = [
      { brand: "GM - Chevrolet", family: "Zafira", source: "pt:Opel Zafira" },
      { brand: "NETA", family: "X", source: "commons:Neta X 002.jpg" },
    ];
    const article = await findFallback(fakeApis({}).getJson, "GM - Chevrolet", "Zafira", titles);
    expect(article).toMatchObject({ id: "wikipedia:pt:Opel Zafira", label: "Opel Zafira" });
    const { getJson, urls } = fakeApis({});
    const file = await findFallback(getJson, "NETA", "X", titles);
    expect(file).toMatchObject({ id: "commons:Neta X 002.jpg", label: "NETA X" });
    expect(urls.some((url) => url.includes("list=search"))).toBe(false);
  });
});

describe("fallbackFitsModel", () => {
  it("lends the line's picture only to a model it names", async () => {
    const { fallbackFitsModel } = await import("./fallback.ts");
    expect(fallbackFitsModel("Toyota Hilux", "Toyota Hilux SW4", "Toyota")).toBe(true);
    expect(fallbackFitsModel("Porsche 911", "Porsche 911 Targa", "Porsche")).toBe(true);
    expect(fallbackFitsModel("BYD Song Plus", "BYD Song Pro", "BYD")).toBe(true);
    expect(fallbackFitsModel("Volvo XC90", "Volvo EX40", "Volvo")).toBe(false);
    expect(fallbackFitsModel("Opel Zafira", "Chevrolet Zafira", "GM - Chevrolet")).toBe(true);
  });
});

describe("fallbackFitsMotorcycle", () => {
  it("takes a line's picture when its title is in the name or says the displacement", async () => {
    const { fallbackFitsMotorcycle } = await import("./fallback.ts");
    expect(fallbackFitsMotorcycle("Honda CB500X", "CB 500X", "HONDA", 500)).toBe(true);
    expect(fallbackFitsMotorcycle("Royal Enfield Bullet", "Bullet 500", "Royal Enfield", 500)).toBe(true);
    expect(fallbackFitsMotorcycle("Honda CBX 750F", "CB 500X", "HONDA", 500)).toBe(false);
    expect(fallbackFitsMotorcycle("Honda Super Cub", "SUPER HAWK 1000", "HONDA", 1000)).toBe(false);
    // The displacement, not inside a longer number: 1250 is not 250.
    expect(fallbackFitsMotorcycle("Yamaha Fazer 250", "FZ25 250 FAZER FLEX", "YAMAHA", 250)).toBe(true);
    expect(fallbackFitsMotorcycle("BMW R 1250 GS", "G 310 GS", "BMW", 250)).toBe(false);
  });

  it("checks the numbers of a Commons file, whose label is just the line", async () => {
    const { fallbackFitsMotorcycle } = await import("./fallback.ts");
    expect(fallbackFitsMotorcycle("HONDA NXR", "NXR 160 BROS FLEX", "HONDA", 160, "Honda NXR 750 Dakar.jpg")).toBe(false);
    expect(fallbackFitsMotorcycle("Harley-Davidson XL", "XL 883 R", "HARLEY-DAVIDSON", 883, "Harley Davidson XL 1200.jpg")).toBe(false);
    expect(fallbackFitsMotorcycle("Harley-Davidson XL", "XL 1200 CUSTOM", "HARLEY-DAVIDSON", 1200, "Harley Davidson XL 1200.jpg")).toBe(true);
  });
});

describe("commonsNumbersFit", () => {
  it("skips years, counters and photo ids", async () => {
    const { commonsNumbersFit } = await import("./fallback.ts");
    expect(commonsNumbersFit("Husqvarna TE 250 2015.jpg", "TE 250 Heritage")).toBe(true);
    expect(commonsNumbersFit("Husqvarna 610 SM 2000 IMG 0801.jpg", "SM 610")).toBe(true);
    expect(commonsNumbersFit("Cagiva Navigator 1000 (12213723496).jpg", "NAVIGATOR 1000")).toBe(true);
    expect(commonsNumbersFit("Husqvarna TE 250 2015.jpg", "TE 300")).toBe(false);
    expect(commonsNumbersFit("Moscow, Bajaj Dominar 400 green, Aug 2026 06.jpg", "DOMINAR 160")).toBe(false);
  });
});

describe("lineLabel", () => {
  it("does not repeat a brand the line starts with", async () => {
    const { lineLabel } = await import("./fallback.ts");
    expect(lineLabel("SERES", "SERES 3")).toBe("SERES 3");
    expect(lineLabel("JAC", "iEV 40")).toBe("JAC iEV 40");
    expect(lineLabel("VW - VolksWagen", "Fusca")).toBe("Volkswagen Fusca");
  });
});

describe("motorcycleLine", () => {
  it("takes the model with its number, or a two-word name", () => {
    expect(motorcycleLine("CG 160 TITAN FLEXONE/Ed.Especial 40 Anos")).toBe("CG 160");
    expect(motorcycleLine("XRE 190/ Flex")).toBe("XRE 190");
    expect(motorcycleLine("WEB 97cc")).toBe("WEB 97");
    expect(motorcycleLine("NX-4 FALCON 400")).toBe("NX-4");
    expect(motorcycleLine("CB 500F")).toBe("CB 500F");
    expect(motorcycleLine("FAT BOB FXDF")).toBe("FAT BOB");
    expect(motorcycleLine("990 ADVENTURE")).toBe("990 ADVENTURE");
    expect(motorcycleLine("1190 RC8 R")).toBeNull();
    expect(motorcycleLine("SBM 600 T")).toBe("SBM 600");
  });

  it("gives nothing for a plain word or a trim after it", () => {
    expect(motorcycleLine("SPEED")).toBeNull();
    expect(motorcycleLine("TURBO PLUS")).toBe("TURBO PLUS");
    expect(motorcycleLine("CITY FLEX")).toBeNull();
    expect(motorcycleLine("T1")).toBeNull();
  });
});

describe("motorcycleTitleFits", () => {
  it("finds the model with or without spaces, alone or before a name", () => {
    expect(motorcycleTitleFits("Moto Honda Flex Titan CG 150 Mix Fuel Injection 06 2009 Itu.jpg", "HONDA", "CG 150")).toBe(true);
    expect(motorcycleTitleFits("Honda CB500F@Motodays 2017.jpg", "HONDA", "CB 500F")).toBe(true);
    expect(motorcycleTitleFits("YamahaXTZLander250.JPG", "YAMAHA", "XTZ 250")).toBe(false);
    expect(motorcycleTitleFits("Yamaha XTZ250Tenere.jpg", "YAMAHA", "XTZ 250")).toBe(true);
    expect(motorcycleTitleFits("Harley Davidson Fat Bob 114.jpg", "HARLEY-DAVIDSON", "FAT BOB")).toBe(true);
  });

  it("rejects other models, other brands and drifting searches", () => {
    expect(motorcycleTitleFits("Honda NXR 150 Bros 01.jpg", "HONDA", "NX 150")).toBe(false);
    expect(motorcycleTitleFits("Honda CB500X 2024-05-23.jpg", "HONDA", "CB 500")).toBe(false);
    expect(motorcycleTitleFits("Honda CG 1600.jpg", "HONDA", "CG 160")).toBe(false);
    expect(motorcycleTitleFits("Sundown on stations - panoramio.jpg", "SUNDOWN", "WEB 97")).toBe(false);
    expect(motorcycleTitleFits("Yamaha CG 150.jpg", "HONDA", "CG 150")).toBe(false);
  });
});

describe("findMotorcycleFallback", () => {
  it("takes a Commons file naming the model, searching the glued spelling too", async () => {
    const { getJson, urls } = fakeApis({ commons: ["File:Honda CB500F@Motodays 2017.jpg"] });
    const found = await findMotorcycleFallback(getJson, "HONDA", "CB 500F");
    expect(found?.id).toBe("commons:Honda CB500F@Motodays 2017.jpg");
    expect(found?.label).toBe("Honda CB 500F");
    expect(urls.some((url) => url.includes("commons") && url.includes("srsearch"))).toBe(true);
  });

  it("uses a source chosen by hand for the model", async () => {
    const { getJson } = fakeApis({});
    const titles = [{ brand: "HONDA", family: "moto:CG 160", source: "commons:Honda CG 160 Titan.jpg" }];
    expect((await findMotorcycleFallback(getJson, "HONDA", "CG 160", titles))?.id).toBe("commons:Honda CG 160 Titan.jpg");
  });
});

describe("motorcycleTitleFits with a bare number", () => {
  it("needs the brand right before it", () => {
    expect(motorcycleTitleFits("Husqvarna 701 Supermoto in Fisciano.jpg", "HUSQVARNA", "701")).toBe(true);
    expect(motorcycleTitleFits("BIRMINGHAM 24 NOV 1997 SABENA SOBELAIR BOEING 737-400 OO-SBM (15842010114).jpg", "SBM", "400")).toBe(false);
  });
});
