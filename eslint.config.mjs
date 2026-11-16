import { astro, base, node, prettier, react, typescript } from '@systemcluster/eslint-config'

import packageJson from './package.json' with { type: 'json' }

/** @type {import('eslint').Linter.Config[]} */
const config = [
    {
        ignores: [
            'node_modules/**',
            'dist/**',
            '**/.astro/**',
            'coverage/**',
            '**/*.tsbuildinfo',
            'native/target/**',
            'native/gen/**',
        ],
    },
    base,
    typescript,
    node,
    { settings: { node: { version: packageJson.engines.node } } },
    prettier,
    react,
    astro,
]

export default config
