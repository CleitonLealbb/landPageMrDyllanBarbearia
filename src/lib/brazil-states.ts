export const brazilStateNames: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
};
const normalized = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").trim().toUpperCase();
export const brazilStates = Object.entries(brazilStateNames).sort((a, b) =>
  a[1].localeCompare(b[1], "pt-BR"),
);
export function stateUF(region: string) {
  const value = normalized(region);
  return (
    brazilStates.find(
      ([uf, name]) => uf === value || normalized(name) === value,
    )?.[0] ?? ""
  );
}
