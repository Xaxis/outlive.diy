import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

// eslint-config-next ships flat configs directly from version 16, so there is
// no compatibility shim here.
const config = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // Underscore-prefixed arguments are the render-callback convention used in
      // a few places. Explicit `any` stays banned.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // A 3D scene is driven imperatively: a camera, a light and a mesh are
    // mutable objects that a frame loop moves sixty times a second, which is
    // the whole contract of the renderer and not a React value being edited.
    files: ['components/world/**'],
    rules: { 'react-hooks/immutability': 'off' },
  },
  {
    ignores: ['.next/**', '.next-dev/**', 'out/**', 'node_modules/**', 'next-env.d.ts'],
  },
]

export default config
