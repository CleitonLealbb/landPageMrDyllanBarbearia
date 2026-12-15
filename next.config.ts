import type { NextConfig } from "next";


const nextConfig: NextConfig = {
  webpack(config) {
    // Remove loaders padrão do Next que tratam SVG como componente React
    config.module.rules = config.module.rules.map((rule: unknown) => {
      if (
        typeof rule === "object" && rule !== null && "test" in rule &&
        rule.test instanceof RegExp &&
        rule.test.test(".svg")
      ) {
        return { ...rule, exclude: /\.svg$/i };
      }
      return rule;
    });

    // Força svg como arquivo estático
    config.module.rules.push({
      test: /\.svg$/i,
      type: "asset/resource",
    });

    return config;
  },
};

export default nextConfig;
