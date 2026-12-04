"use client";

type AdminFilterOption = readonly [value: string, label: string];

type Props = {
  value: string;
  options: readonly AdminFilterOption[];
};

export function AdminFilterSelect({ value, options }: Props) {
  return (
    <select
      name="status"
      defaultValue={value}
      aria-label="Filtrar por status"
      onChange={(event) => event.currentTarget.form?.requestSubmit()}
    >
      <option value="">Todos os status</option>
      {options.map(([optionValue, label]) => <option value={optionValue} key={optionValue}>{label}</option>)}
    </select>
  );
}
