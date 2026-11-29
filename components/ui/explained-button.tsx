"use client";

import type * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";

import { useDisabledHint } from "./disabled-hint";
import { PlainButton } from "./button";

type PlainProps = React.ComponentProps<typeof PlainButton>;

/** Gesperrter Button, der seinen Grund zeigt (siehe `Button.disabledReason`). */
export function ExplainedButton({ reason, ...rest }: PlainProps & { reason: string }) {
  const { triggerProps, bubble } = useDisabledHint(reason);
  // Der Grund ersetzt einen nativen title, sonst erscheinen zwei Tooltips.
  const props = { ...rest, title: undefined };
  return (
    <>
      <PlainButton {...(mergeProps(props, triggerProps ?? {}) as PlainProps)} focusableWhenDisabled />
      {bubble}
    </>
  );
}
