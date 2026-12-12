export default function SearchField({ value, onChange, placeholder }) {
  return (
    <input
      className="input sm:max-w-xs"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      type="search"
    />
  );
}
