import PageSkeleton from "@/components/premium/PageSkeleton";

// Shown in <main> while the next client page loads, so a click on the menu
// switches pages straight away instead of waiting for the server. It also lets
// Next.js prefetch these pages. Same idea as (manage)/loading.tsx.
export default function AuthLoading() {
  return <PageSkeleton />;
}
