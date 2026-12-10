import type { Rule } from 'eslint'

import { isTComponent } from '../utils/isTranslationCall.js'
import {
  findAttribute,
  findUseTranslateT,
  getComponentContext,
  isStaticString,
} from '../utils/tComponent.js'

function isTagParam(node: any): boolean {
  return (
    node?.type === 'JSXElement' ||
    node?.type === 'JSXFragment' ||
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression'
  )
}

function isJsxChild(el: any): boolean {
  const p = el.parent
  return (
    (p.type === 'JSXElement' || p.type === 'JSXFragment') &&
    Array.isArray(p.children) &&
    p.children.includes(el)
  )
}

// Callbacks of these run synchronously while their caller runs, so they inherit
// the caller's render-or-not status.
const ITERATION_METHODS = new Set([
  'map',
  'flatMap',
  'forEach',
  'filter',
  'find',
  'findLast',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'sort',
  'toSorted',
])
// Array-building calls store the element instead of consuming it; whether the
// array is used at render is decided by the enclosing function's position.
const NON_SINK_METHODS = new Set(['push', 'unshift', 'concat'])
// Any name but an event handler's.
const RENDER_PROP_NAME = /^(?!(on|handle)[A-Z])/
const RENDER_FUNCTION_NAME = /^(render[A-Z]|[A-Z])/

function isFunction(node: any): boolean {
  return (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression' ||
    node.type === 'FunctionDeclaration'
  )
}

function calleeName(call: any): string | null {
  const callee = call.callee
  if (callee.type === 'Identifier') return callee.name
  if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name ?? null
  return null
}

function functionName(fn: any): string | null {
  if (fn.id?.type === 'Identifier') return fn.id.name
  const p = fn.parent
  if (p.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name
  return null
}

// How a function nested in the component runs:
// - 'inline': synchronously while its caller runs (IIFE, iteration callback,
//   useMemo); what it builds is still an ordinary value of the caller.
// - 'render-prop': called by a child at render (`cell`, `footer`,
//   `renderItem`, children-as-function); only a returned <T> is rendered.
// - 'deferred': anything else, including whatever is not recognised.
// `viaReturn`: the <T> reached the function through its return value.
function functionRole(fn: any, viaReturn: boolean): 'inline' | 'render-prop' | 'deferred' {
  const p = fn.parent
  if (p.type === 'CallExpression') {
    if (p.callee === fn) return 'inline'
    const name = calleeName(p)
    if (name === 'useMemo') return 'inline'
    const iterates =
      p.callee.type === 'MemberExpression' && name !== null && ITERATION_METHODS.has(name)
    return iterates ? 'inline' : 'deferred'
  }
  let name: string | null = null
  let pattern = RENDER_PROP_NAME
  if (p.type === 'JSXExpressionContainer') {
    if (p.parent.type !== 'JSXAttribute') return viaReturn ? 'render-prop' : 'deferred'
    if (p.parent.name.type === 'JSXIdentifier') name = p.parent.name.name
  } else if (p.type === 'Property' && p.value === fn) {
    if (!p.computed && p.key.type === 'Identifier') name = p.key.name
  } else {
    name = functionName(fn)
    pattern = RENDER_FUNCTION_NAME
  }
  return viaReturn && name !== null && pattern.test(name) ? 'render-prop' : 'deferred'
}

// A t() string is fixed when called; a <T> follows a language switch. So the
// fix is only equivalent where the <T> is created during render of the
// component owning `t`. Event handlers, async callbacks, hook arguments, a
// <T> handed to another function, and anything unrecognised count as deferred.
function isCreatedDuringRender(el: any, owner: any): boolean {
  let child = el
  let viaReturn = false
  // Past a render prop the walk only meets its container (e.g. the column
  // definition passed to `columnHelper.accessor(...)`), not the <T> itself.
  let checkSinks = true
  while (child.parent) {
    const parent = child.parent
    if (parent === owner) return true
    if (isFunction(parent)) {
      const returned = viaReturn || (parent.expression === true && parent.body === child)
      const role = functionRole(parent, returned)
      if (role === 'deferred') return false
      if (role === 'render-prop') checkSinks = false
      viaReturn = false
    } else if (parent.type === 'ReturnStatement') {
      viaReturn = true
    } else if (
      checkSinks &&
      (parent.type === 'CallExpression' || parent.type === 'NewExpression') &&
      parent.callee !== child &&
      !isFunction(child)
    ) {
      const name = calleeName(parent)
      if (name === null || !NON_SINK_METHODS.has(name)) return false
    }
    child = parent
  }
  return true
}

const rule: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Prefer the t() function over the <T> component when the <T> has a static key/default and no tag interpolation.',
      url: 'https://github.com/MyEasyFarm/eslint-plugin-tolgee/blob/main/docs/rules/prefer-t-function.md',
    },
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    messages: {
      preferTFunctionFixable:
        "This <T> has no tag interpolation and a static key/default — t('{{key}}', ...) is equivalent here and matches the codebase's dominant t() usage.",
      preferTFunctionDeferred:
        "This <T> has no tag interpolation and a static key/default, but it is created outside render (event handler, async callback, hook argument or a value handed to another function). A t('{{key}}', ...) string is fixed when called and does not follow a language switch, unlike <T>.",
      convertToTFunction:
        "Replace with t('{{key}}', ...). The text will stay in the current language until this code runs again.",
      preferTFunctionManual:
        'This <T> has no tag interpolation and a static key/default — prefer t() from useTranslate(). No t binding is in scope here, so this must be converted manually.',
    },
  },

  create(context: Rule.RuleContext): Rule.RuleListener {
    return {
      JSXOpeningElement(node: any) {
        if (!isTComponent(node.name)) return

        const el = node.parent

        // 1. Children present
        const hasNonWhitespaceChild = el.children?.some(
          (child: any) => !(child.type === 'JSXText' && child.value.trim() === ''),
        )
        if (hasNonWhitespaceChild) return

        // 2. Spread props
        if (node.attributes.some((a: any) => a.type === 'JSXSpreadAttribute')) return

        // 3. ns prop
        if (findAttribute(node, 'ns')) return

        // 4. noWrap / language / orEmpty props
        if (
          findAttribute(node, 'noWrap') ||
          findAttribute(node, 'language') ||
          findAttribute(node, 'orEmpty')
        ) {
          return
        }

        // 5. Missing or dynamic keyName
        const keyAttr = findAttribute(node, 'keyName')
        if (!keyAttr || !keyAttr.value) return
        const keyNode =
          keyAttr.value.type === 'JSXExpressionContainer' ? keyAttr.value.expression : keyAttr.value
        if (!isStaticString(keyNode)) return

        // 6. JSX in params
        const paramsAttr = findAttribute(node, 'params')
        let paramsObj: any = null
        if (paramsAttr) {
          paramsObj =
            paramsAttr.value?.type === 'JSXExpressionContainer' ? paramsAttr.value.expression : null
          if (paramsObj?.type !== 'ObjectExpression') return
          // Bail on any param that can't be statically flattened into a t() scalar
          // arg: a tag handler (JSX element/fragment or a render-prop function) or a
          // spread (SpreadElement, whose contents can't be verified). <T> stays.
          if (paramsObj.properties.some((p: any) => p.type !== 'Property' || isTagParam(p.value))) {
            return
          }
        }

        // 7. Non-static defaultValue
        const dvAttr = findAttribute(node, 'defaultValue')
        if (!dvAttr || !dvAttr.value) return
        const dv =
          dvAttr.value.type === 'JSXExpressionContainer' ? dvAttr.value.expression : dvAttr.value
        if (!isStaticString(dv)) return

        // 8. A useTranslate() t in scope already proves a hook-capable component
        //    encloses the site, so the context heuristic only gates the manual path.
        const variable = findUseTranslateT(context, node)

        if (!variable) {
          if (getComponentContext(node) !== 'component') return
          context.report({ node: el, messageId: 'preferTFunctionManual' })
          return
        }

        const keyRaw = keyNode.type === 'Literal' ? keyNode.value : keyNode.quasis[0].value.cooked

        const fix = (fixer: Rule.RuleFixer) => {
          const keyQuote = String(keyRaw).includes("'") ? '"' : "'"
          const keyText = `${keyQuote}${keyRaw}${keyQuote}`

          let defaultText: string
          if (dv.type === 'TemplateLiteral') {
            defaultText = context.sourceCode.getText(dv)
          } else {
            const defaultQuote = String(dv.value).includes("'") ? '"' : "'"
            defaultText = `${defaultQuote}${dv.value}${defaultQuote}`
          }

          let expr = `t(${keyText}, ${defaultText})`
          if (paramsObj) {
            const paramsContent = context.sourceCode
              .getText()
              .substring(paramsObj.range[0] + 1, paramsObj.range[1] - 1)
              .trim()
            expr = `t(${keyText}, ${defaultText}, { ${paramsContent} })`
          }

          const replacement = isJsxChild(el) ? `{${expr}}` : expr
          return fixer.replaceText(el, replacement)
        }

        const data = { key: String(keyRaw) }
        if (isCreatedDuringRender(el, variable.scope.block)) {
          context.report({ node: el, messageId: 'preferTFunctionFixable', data, fix })
        } else {
          context.report({
            node: el,
            messageId: 'preferTFunctionDeferred',
            data,
            suggest: [{ messageId: 'convertToTFunction', data, fix }],
          })
        }
      },
    }
  },
}

export default rule
