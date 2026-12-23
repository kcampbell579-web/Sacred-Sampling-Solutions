// Practice walkthrough helpers: which website kit page each portal kit links back to.
const SITE = "https://www.sacredsamplingsolutions.com";
export const SITE_KIT_PAGE = {
  "baseline-water": "/kit-heavy-metals",
  "metals-minerals-water": "/kit-metals-minerals",
  "essentials-water": "/kit-essentials",
  "comprehensive-water": "/kit-comprehensive",
  "pfas-water": "/kit-pfas",
  professional: "/kit-professional",
  "no2-air": "/kit-no2",
  "asbestos-core": "/kit-asbestos-core",
  "asbestos-standard": "/kit-asbestos-standard",
  "asbestos-advanced": "/kit-asbestos-advanced",
};
export const shopUrl = (slug) => SITE + (SITE_KIT_PAGE[slug] || "/kits");
