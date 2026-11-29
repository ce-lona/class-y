"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Monitor, Sun, Moon } from "lucide-react"

import { cn } from "@/lib/utils"
import { t } from "@/i18n"

const options = [
  { value: "system", icon: Monitor },
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
] as const

// true im Browser, false beim Server-Rendering, ohne setState im Effect.
const noopSubscribe = () => () => {}
function useMounted() {
  return React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  )
}

function ThemeToggle({
  className,
  withLabels = false,
}: {
  className?: string
  /** Beschriftung neben den Symbolen (z. B. in den Einstellungen). */
  withLabels?: boolean
}) {
  const { theme, setTheme } = useTheme()
  const mounted = useMounted()

  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5",
        className
      )}
    >
      {options.map(({ value, icon: Icon }) => {
        const label = t.theme[value]
        return (
          <button
            key={value}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={mounted && theme === value}
            onClick={() => setTheme(value)}
            className={cn(
              "flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground",
              withLabels ? "h-8 gap-1.5 px-3 text-sm font-semibold" : "size-7",
              mounted && theme === value && "bg-card text-foreground shadow-sm"
            )}
          >
            <Icon className="size-4" />
            {withLabels && <span>{label}</span>}
          </button>
        )
      })}
    </div>
  )
}

export { ThemeToggle }
