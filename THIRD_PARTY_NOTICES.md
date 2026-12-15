# Third-party notices

Dependencies introduced in the Phase 1 foundation, all from the public npm
registry. None were modified; versions are as locked in `package-lock.json`
at the time of writing.

| Package | License | Notes |
| --- | --- | --- |
| next, react, react-dom | MIT | Framework |
| @supabase/supabase-js, @supabase/ssr | MIT | Supabase client libraries |
| tailwindcss, @tailwindcss/turbopack | MIT | Styling |
| zod | MIT | Validation (installed for later use; not yet wired into a form) |
| clsx, tailwind-merge | MIT | Class-name utilities |
| class-variance-authority | Apache-2.0 | Variant-driven component styling |
| lucide-react | ISC | Icon set |
| @radix-ui/react-slot, react-label, react-dropdown-menu, react-dialog | MIT | Unstyled accessible UI primitives — the base for `src/components/ui/` |
| vitest, @vitejs/plugin-react | MIT | Test runner |
| prettier, prettier-plugin-tailwindcss | MIT | Formatting |
| eslint, eslint-config-next | MIT | Linting |

No shadcn/ui CLI-generated code was copied (see `docs/ARCHITECTURE.md` for
why); the components in `src/components/ui/` are original, written against
the same Radix primitives and in the same structural style, so there is no
shadcn/ui license or attribution to carry.

Update this file in the same change that adds a new dependency.
