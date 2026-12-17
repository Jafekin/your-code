import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="currentColor">
      <path d="M1 3h5l4 7 4-7h5l-7 11v7H8v-7Z" />
      <rect x="15" y="17" width="8" height="4" rx="1" />
    </svg>
  );
}
