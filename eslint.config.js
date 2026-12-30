import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
	{
		ignores: ['dist/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', '.local/**']
	},
	js.configs.recommended,
	...ts.configs.strictTypeChecked,
	...svelte.configs.recommended,
	/** @type {import('eslint/config').Config} */ (sonarjs.configs?.recommended),
	prettier,
	...svelte.configs.prettier,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node },
			parserOptions: {
				projectService: {
					defaultProject: 'jsconfig.json'
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.svelte']
			}
		},
		rules: {
			'@typescript-eslint/switch-exhaustiveness-check': [
				'error',
				{ allowDefaultCaseForExhaustiveSwitch: false, requireDefaultForNonUnion: true }
			],
			'@typescript-eslint/consistent-type-assertions': [
				'error',
				{ assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }
			],
			complexity: ['error', 6],
			'max-depth': ['error', 2],
			'no-nested-ternary': 'error',
			'sonarjs/cognitive-complexity': ['error', 6]
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.js'],
		languageOptions: { parserOptions: { parser: ts.parser } }
	},
	{
		// Components get type information, but TypeScript reads their <script> as TS and ignores
		// JSDoc types there (@type, @param, casts). Values typed only that way are any or
		// unresolved, which causes many no-unsafe-* and restrict-* hits and can hide real ones.
		// svelte-check does read the JSDoc and remains the type check for components. Tracked in #93.
		files: ['**/*.svelte'],
		rules: {
			// SonarJS flags Svelte 5 {@render snippet()} calls as using a void return value.
			'sonarjs/no-use-of-empty-return-value': 'off',
			// ban-ts-comment does not report @ts-nocheck inside <script>, while svelte-check honors it.
			'no-warning-comments': ['error', { terms: ['@ts-nocheck'], location: 'anywhere' }]
		}
	},
	{
		files: ['src/lib/ui/Board.svelte'],
		rules: {
			// SonarJS does not see template bind:this={tubeEls[i]} assignments populating tubeEls.
			'sonarjs/no-empty-collection': 'off'
		}
	},
	{
		files: ['src/service-worker.js'],
		languageOptions: { globals: globals.serviceworker },
		rules: {
			// ASSETS and AUDIO are build-time placeholders filled by vite.config.js.
			'sonarjs/no-empty-collection': 'off'
		}
	},
	{
		files: ['tests/**/*.js'],
		rules: {
			'@typescript-eslint/no-non-null-assertion': 'off',
			'@typescript-eslint/no-floating-promises': [
				'error',
				{ allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: 'test' }] }
			]
		}
	},
	{
		// TypeScript ignores the JSDoc type on these bind:this `let` declarations, so SonarJS sees
		// undefined. Each element is read only after mount.
		files: [
			'src/lib/ui/Ambience.svelte',
			'src/lib/ui/Board.svelte',
			'src/lib/ui/HowTo.svelte',
			'src/lib/ui/Modal.svelte'
		],
		rules: {
			'sonarjs/null-dereference': 'off'
		}
	},
	{
		// TypeScript ignores the JSDoc `() => void` type on `fn`, so setTimeout(fn) looks like a
		// string eval; every caller passes an arrow function.
		files: ['src/lib/ui/Results.svelte'],
		rules: {
			'@typescript-eslint/no-implied-eval': 'off'
		}
	},
	// Existing strict-lint exceptions, tracked in #93 (71 files, 1749 violations): listed by file
	// with only the rules each breaks.
	{
		files: ['scripts/generate-icons.mjs'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/App.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unused-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/ads.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/no-alphabetical-sort': 'off'
		}
	},
	{
		files: ['src/lib/fx/audio.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['src/lib/fx/haptics.js'],
		rules: {
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/fx/particles.js'],
		rules: {
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/game/generator.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/different-types-comparison': 'off'
		}
	},
	{
		files: ['src/lib/game/layout.js'],
		rules: {
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/levels.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/profile.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/function-return-type': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/game/rules.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unnecessary-type-conversion': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/scoring.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/snapshot.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/game/solver.js'],
		rules: {
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-alphabetical-sort': 'off'
		}
	},
	{
		files: ['src/lib/game/streak.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off'
		}
	},
	{
		files: ['src/lib/puzzles.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/state/ads.svelte.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-meaningless-void-operator': 'off',
			'sonarjs/void-use': 'off'
		}
	},
	{
		files: ['src/lib/state/game.svelte.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/state/install.svelte.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/state/profile.svelte.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-assignment': 'off'
		}
	},
	{
		files: ['src/lib/state/session.svelte.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/state/updates.svelte.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/use-unknown-in-catch-callback-variable': 'off'
		}
	},
	{
		files: ['src/lib/ui/AdAside.svelte'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off'
		}
	},
	{
		files: ['src/lib/ui/Ambience.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/ui/Ball.svelte'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off'
		}
	},
	{
		files: ['src/lib/ui/Board.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['src/lib/ui/Coin.svelte'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off'
		}
	},
	{
		files: ['src/lib/ui/GiftDialog.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off'
		}
	},
	{
		files: ['src/lib/ui/Home.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/HowTo.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/ui/Icon.svelte'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/ui/LevelMap.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/Modal.svelte'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-nested-conditional': 'off',
			'sonarjs/no-unenclosed-multiline-block': 'off'
		}
	},
	{
		files: ['src/lib/ui/Play.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-never': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'no-nested-ternary': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/concise-regex': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['src/lib/ui/PlayAd.svelte'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off'
		}
	},
	{
		files: ['src/lib/ui/ReplaceLevel.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off'
		}
	},
	{
		files: ['src/lib/ui/Results.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/RollingNumber.svelte'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off'
		}
	},
	{
		files: ['src/lib/ui/Settings.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/ui/Shop.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/Stats.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/ui/Toasts.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off'
		}
	},
	{
		files: ['src/lib/ui/Trophies.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/ui/UpdatePrompt.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off'
		}
	},
	{
		files: ['src/lib/ui/ZenPicker.svelte'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/lib/ui/launch.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['src/lib/worker.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off'
		}
	},
	{
		files: ['src/service-worker.js'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/ads.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-floating-promises': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off',
			'no-nested-ternary': 'off',
			'sonarjs/no-nested-conditional': 'off'
		}
	},
	{
		files: ['tests/audio.test.js'],
		rules: {
			'@typescript-eslint/no-base-to-string': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off'
		}
	},
	{
		files: ['tests/browser/ads.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'@typescript-eslint/unbound-method': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off',
			'sonarjs/no-unenclosed-multiline-block': 'off'
		}
	},
	{
		files: ['tests/browser/game.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off',
			'sonarjs/prefer-regexp-exec': 'off'
		}
	},
	{
		files: ['tests/browser/helpers.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/launch.spec.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/unbound-method': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/loading-input.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/unbound-method': 'off'
		}
	},
	{
		files: ['tests/browser/profile.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/pwa.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'sonarjs/no-alphabetical-sort': 'off',
			'sonarjs/prefer-regexp-exec': 'off',
			'sonarjs/prefer-specific-assertions': 'off'
		}
	},
	{
		files: ['tests/browser/screen-fit.spec.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'sonarjs/no-fixed-wait-in-tests': 'off'
		}
	},
	{
		files: ['tests/browser/time.spec.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off'
		}
	},
	{
		files: ['tests/copies.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/csp.test.js'],
		rules: {
			'sonarjs/prefer-regexp-exec': 'off'
		}
	},
	{
		files: ['tests/layout.test.js'],
		rules: {
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/logic.test.js'],
		rules: {
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/cognitive-complexity': 'off'
		}
	},
	{
		files: ['tests/particles.test.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/profile.test.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/session.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			complexity: 'off',
			'max-depth': 'off',
			'sonarjs/no-nested-assignment': 'off'
		}
	},
	{
		files: ['tests/sound.test.js'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'max-depth': 'off'
		}
	},
	{
		files: ['tests/storage-reset.test.js'],
		rules: {
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off'
		}
	},
	{
		files: ['tests/storage.test.js'],
		rules: {
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/restrict-plus-operands': 'off',
			'@typescript-eslint/unbound-method': 'off'
		}
	},
	{
		files: ['tests/without-seconds.test.js'],
		rules: {
			'@typescript-eslint/no-unsafe-return': 'off',
			'sonarjs/different-types-comparison': 'off'
		}
	},
	{
		files: ['vite.config.js'],
		rules: {
			'sonarjs/no-alphabetical-sort': 'off'
		}
	}
);
