import { Controller, type Control, type UseFormRegister } from "react-hook-form";
import { FormField } from "@/components/forms/form-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { countryOptions, type AddressInput } from "@/lib/validators";
import { t } from "@/i18n";

export function AddressFields<T extends AddressInput>({
  register,
  control,
  variant = "stacked",
}: {
  register: UseFormRegister<T>;
  control: Control<T>;
  /** "grid": Felder für das 12er-Raster einer FormSection (Nr. und PLZ schmal). */
  variant?: "stacked" | "grid";
}) {
  const countrySelect = (
    <Controller
      control={control}
      name={"country" as never}
      render={({ field }) => (
        <Select value={field.value} onValueChange={field.onChange}>
          <SelectTrigger id="country" className="w-full">
            <SelectValue>
              {(value: string) =>
                countryOptions.some((option) => option.value === value)
                  ? t.countries[value as keyof typeof t.countries]
                  : undefined
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {countryOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {t.countries[option.value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );

  if (variant === "grid") {
    return (
      <>
        <FormField id="street" label={t.companies.street} span={9}>
          <Input id="street" autoComplete="address-line1" {...register("street" as never)} />
        </FormField>
        <FormField id="house_number" label={t.companies.houseNumber} span={3} half>
          <Input id="house_number" {...register("house_number" as never)} />
        </FormField>
        <FormField id="postal_code" label={t.companies.postalCode} span={3} half>
          <Input
            id="postal_code"
            inputMode="numeric"
            autoComplete="postal-code"
            className="tabular-nums"
            {...register("postal_code" as never)}
          />
        </FormField>
        <FormField id="city" label={t.companies.city} span={9}>
          <Input id="city" autoComplete="address-level2" {...register("city" as never)} />
        </FormField>
        <FormField id="country" label={t.companies.country} span={6}>
          {countrySelect}
        </FormField>
      </>
    );
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="street">{t.companies.street}</Label>
          <Input id="street" {...register("street" as never)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="house_number">{t.companies.houseNumber}</Label>
          <Input id="house_number" {...register("house_number" as never)} />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="postal_code">{t.companies.postalCode}</Label>
          <Input id="postal_code" {...register("postal_code" as never)} />
        </div>
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="city">{t.companies.city}</Label>
          <Input id="city" {...register("city" as never)} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="country">{t.companies.country}</Label>
        {countrySelect}
      </div>
    </>
  );
}
