export const APP_NAME = "Mizizi";

export function pageHead(title: string, description: string, options: { noindex?: boolean } = {}) {
  const fullTitle = `${title} | ${APP_NAME}`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      // Workspace pages are private; only the sign-in page should be indexed.
      ...(options.noindex === false ? [] : [{ name: "robots", content: "noindex, nofollow" }]),
    ],
  };
}
