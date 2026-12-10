import * as tseslintParser from '@typescript-eslint/parser'
import type { Linter } from 'eslint'
import { run } from 'eslint-vitest-rule-tester'
import { expect } from 'vitest'

import rule from '../../src/rules/prefer-t-function.js'

const C = `function C() { const { t } = useTranslate();`

// eslint-vitest-rule-tester cannot assert suggestion output, so apply each
// report's single suggestion by hand. One output per expected report, in order.
function deferredCase(code: string, ...outputs: string[]) {
  return {
    code,
    output: null,
    errors: (messages: Linter.LintMessage[]) => {
      expect(messages.map((m) => [m.messageId, m.fix])).toEqual(
        outputs.map(() => ['preferTFunctionDeferred', undefined]),
      )
      messages.forEach((m, i) => {
        expect(m.suggestions?.map((sug) => sug.messageId)).toEqual(['convertToTFunction'])
        const { range, text } = m.suggestions![0]!.fix
        expect(code.slice(0, range[0]) + text + code.slice(range[1])).toBe(outputs[i])
      })
    },
  }
}

run({
  name: 'prefer-t-function',
  rule: rule as never,
  languageOptions: {
    parser: tseslintParser as never,
    ecmaVersion: 2020,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: {
        jsx: true,
      },
    },
  },

  valid: [
    // 1. Tag interpolation in params
    {
      code: `function C() { return <T keyName="k" defaultValue="Hi <br></br>" params={{ br: <br /> }} /> }`,
    },
    // 2. Fragment param
    {
      code: `function C() { return <T keyName="k" defaultValue="x" params={{ nbsp: <>&nbsp;</> }} /> }`,
    },
    // 3. Class render() method
    {
      code: `class C extends Component { render() { return <T keyName="k" defaultValue="x" /> } }`,
    },
    // 4. Module-scope object literal
    { code: `const routes = [{ label: <T keyName="k" defaultValue="x" /> }]` },
    // 5. Plain lowercase function
    { code: `function validate() { return <T keyName="k" defaultValue="x" /> }` },
    // 6. ns prop
    { code: `function C() { return <T keyName="k" defaultValue="x" ns="other" /> }` },
    // 7. noWrap prop
    { code: `function C() { return <T keyName="k" defaultValue="x" noWrap /> }` },
    // 8. Spread props
    { code: `function C() { return <T keyName="k" {...rest} /> }` },
    // 9. Dynamic keyName
    { code: `function C() { return <T keyName={dynamic} defaultValue="x" /> }` },
    // 10. Template-literal default WITH expressions -> bail
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue={\`Hi \${name}\`} /> }`,
    },
    // 11. Lowercase-const arrow ('plain')
    { code: `const x = () => <T keyName="k" defaultValue="x" />` },
    // 12. Anonymous callback inside component, no t in scope -> undecidable, bail
    {
      code: `function C() { return <>{items.map(() => <T keyName="k" defaultValue="x" />)}</> }`,
    },
    // 13. React.memo/HOC anonymous
    { code: `const Foo = React.memo(() => <T keyName="k" defaultValue="x" />)` },
    // 14. A plain t() call already present (no <T>)
    { code: `function C() { const { t } = useTranslate(); return t('k', 'x') }` },
    // 28. Arrow render-prop tag handler in params -> must stay <T>
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue="<p>Hi</p>" params={{ p: (chunks) => <p>{chunks}</p> }} /> }`,
    },
    // 29. Arrow render-prop with a TS-annotated parameter
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue="<p>Hi</p>" params={{ p: (chunks: ReactNode) => <p className="mb-[10px]">{chunks}</p> }} /> }`,
    },
    // 30. FunctionExpression tag handler in params
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue="<b>Hi</b>" params={{ b: function (chunks) { return <b>{chunks}</b> } }} /> }`,
    },
    // 31. Method-shorthand tag handler in params
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue="<p>Hi</p>" params={{ p(chunks) { return <p>{chunks}</p> } }} /> }`,
    },
    // 32. Spread in params -> contents unverifiable, stay <T>
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="k" defaultValue="Hi {name}" params={{ ...rest, name }} /> }`,
    },
  ],

  invalid: [
    // 15. No t in scope
    {
      code: `function C() { return <T keyName="foo" defaultValue="Hello" /> }`,
      output: null,
      errors: [{ messageId: 'preferTFunctionManual' }],
    },
    // 16. Shadowing, dangerous direction
    {
      code: `function C() { const { t } = useTranslate(); return inner(); function inner() { const t = somethingElse; return <T keyName="foo" defaultValue="x" /> } }`,
      output: null,
      errors: [{ messageId: 'preferTFunctionManual' }],
    },
    // 17. Shadowing, simple
    {
      code: `function C() { const t = somethingElse; return <T keyName="foo" defaultValue="x" /> }`,
      output: null,
      errors: [{ messageId: 'preferTFunctionManual' }],
    },
    // 18. Plain bare-attribute key/default, standalone return
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="foo" defaultValue="Hello" /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', 'Hello') }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 19. Container-wrapped default
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="foo" defaultValue={'Hello'} /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', 'Hello') }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 20. Container-wrapped key
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName={'foo'} defaultValue="Hello" /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', 'Hello') }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 21. JSX-child position -> braces injected
    {
      code: `function C() { const { t } = useTranslate(); return <div><T keyName="foo" defaultValue="Hello" /></div> }`,
      output: `function C() { const { t } = useTranslate(); return <div>{t('foo', 'Hello')}</div> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 22. Attribute-value position -> no extra braces
    {
      code: `function C() { const { t } = useTranslate(); return <div title={<T keyName="foo" defaultValue="Hi" />} /> }`,
      output: `function C() { const { t } = useTranslate(); return <div title={t('foo', 'Hi')} /> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 23. Logical position -> no braces
    {
      code: `function C() { const { t } = useTranslate(); return <>{cond && <T keyName="foo" defaultValue="Hi" />}</> }`,
      output: `function C() { const { t } = useTranslate(); return <>{cond && t('foo', 'Hi')}</> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 24. Conditional position -> no braces
    {
      code: `function C() { const { t } = useTranslate(); return <>{cond ? <T keyName="foo" defaultValue="Hi" /> : null}</> }`,
      output: `function C() { const { t } = useTranslate(); return <>{cond ? t('foo', 'Hi') : null}</> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 25. Param-flatten FIX
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="foo" defaultValue="Hi {name}" params={{ name }} /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', 'Hi {name}', { name }) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 26. Quote escaping (default contains ')
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="foo" defaultValue="You don't have access" /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', "You don't have access") }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 27. Zero-expression template-literal default FIX, verbatim
    {
      code: `function C() { const { t } = useTranslate(); return <T keyName="foo" defaultValue={\`{count, plural, one {# item} other {# items}}\`} /> }`,
      output: `function C() { const { t } = useTranslate(); return t('foo', \`{count, plural, one {# item} other {# items}}\`) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 33. Anonymous map callback inside component, t in scope -> fix
    {
      code: `function C() { const { t } = useTranslate(); return <>{items.map(() => <T keyName="k" defaultValue="x" />)}</> }`,
      output: `function C() { const { t } = useTranslate(); return <>{items.map(() => t('k', 'x'))}</> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 34. Nested anonymous arrows inside useCallback, t in scope -> deferred, suggestion only
    deferredCase(
      `const FileManager = () => { const { t } = useTranslate(); const confirmDelete = useCallback((file: File) => () => { openModal({ title: <T keyName="k" defaultValue="Delete file?" /> }) }, []) }`,
      `const FileManager = () => { const { t } = useTranslate(); const confirmDelete = useCallback((file: File) => () => { openModal({ title: t('k', 'Delete file?') }) }, []) }`,
    ),
    // 35. HOC-wrapped anonymous component with its own useTranslate -> fix
    {
      code: `const Foo = React.memo(() => { const { t } = useTranslate(); return <T keyName="k" defaultValue="x" /> })`,
      output: `const Foo = React.memo(() => { const { t } = useTranslate(); return t('k', 'x') })`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // --- Render-time sites inside a nested function: autofix stays ---
    // 36. Table cell render-prop inside useMemo
    {
      code: `${C} const columns = useMemo(() => [columnHelper.accessor('name', { cell: ({ getValue }) => getValue() || <T keyName="k" defaultValue="Unknown" /> })], []) }`,
      output: `${C} const columns = useMemo(() => [columnHelper.accessor('name', { cell: ({ getValue }) => getValue() || t('k', 'Unknown') })], []) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 37. Column footer render-prop with a block body; a sibling onClick does not enclose the <T>
    {
      code: `${C} const columns = useMemo(() => [{ footer: () => { return <ButtonMini onClick={() => go()}><T keyName="k" defaultValue="Show all" /></ButtonMini> } }], []) }`,
      output: `${C} const columns = useMemo(() => [{ footer: () => { return <ButtonMini onClick={() => go()}>{t('k', 'Show all')}</ButtonMini> } }], []) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 38. .map directly in JSX
    {
      code: `${C} return <tbody>{items.map((p) => <tr key={p.id}><td><T keyName="k" defaultValue="All" /></td></tr>)}</tbody> }`,
      output: `${C} return <tbody>{items.map((p) => <tr key={p.id}><td>{t('k', 'All')}</td></tr>)}</tbody> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 39. List option render-prop built in a .map
    {
      code: `${C} const options = Object.keys(columns).map((value) => ({ value, rightSide: () => <T keyName="k" defaultValue="Preview" /> })) }`,
      output: `${C} const options = Object.keys(columns).map((value) => ({ value, rightSide: () => t('k', 'Preview') })) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 40. Options object pushed to a local array in a useMemo forEach
    {
      code: `${C} const opts = useMemo(() => { const options = []; list.forEach((item) => { options.push({ subtitle: <><T keyName="k" defaultValue="Created: {date}" params={{ date: item.date }} /></> }) }); return options }, [list]) }`,
      output: `${C} const opts = useMemo(() => { const options = []; list.forEach((item) => { options.push({ subtitle: <>{t('k', 'Created: {date}', { date: item.date })}</> }) }); return options }, [list]) }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 41. Render-prop JSX attribute
    {
      code: `${C} return <List renderItem={() => <T keyName="k" defaultValue="x" />} /> }`,
      output: `${C} return <List renderItem={() => t('k', 'x')} /> }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },
    // 42. Local render helper
    {
      code: `${C} const renderEmpty = () => <T keyName="k" defaultValue="x" />; return renderEmpty() }`,
      output: `${C} const renderEmpty = () => t('k', 'x'); return renderEmpty() }`,
      errors: [{ messageId: 'preferTFunctionFixable' }],
    },

    // --- Deferred sites: the t() string would not follow a language switch -> suggestion only ---
    // 43. Confirm modal built in a useCallback handler
    deferredCase(
      `${C} const onCloseClick = useCallback((e) => { dispatch(showModal({ modalType: 'confirm', modalProps: { title: <T keyName="lunOed" defaultValue="Are you sure?" />, confirmLabel: <T keyName="rbrahO" defaultValue="Close" /> } })) }, [dispatch]) }`,
      `${C} const onCloseClick = useCallback((e) => { dispatch(showModal({ modalType: 'confirm', modalProps: { title: t('lunOed', 'Are you sure?'), confirmLabel: <T keyName="rbrahO" defaultValue="Close" /> } })) }, [dispatch]) }`,
      `${C} const onCloseClick = useCallback((e) => { dispatch(showModal({ modalType: 'confirm', modalProps: { title: <T keyName="lunOed" defaultValue="Are you sure?" />, confirmLabel: t('rbrahO', 'Close') } })) }, [dispatch]) }`,
    ),
    // 44. Modal props held in a local before dispatch, inside useCallback
    deferredCase(
      `${C} const openDeleteModal = useCallback((id) => { const modalProps = { title: <T keyName="k" defaultValue="Delete?" /> }; dispatch(showModal({ modalProps })) }, [dispatch]) }`,
      `${C} const openDeleteModal = useCallback((id) => { const modalProps = { title: t('k', 'Delete?') }; dispatch(showModal({ modalProps })) }, [dispatch]) }`,
    ),
    // 45. Curried click handler
    deferredCase(
      `${C} const onDelete = useCallback((file) => (e) => { dispatch(showModal({ modalProps: { title: <T keyName="k" defaultValue="Delete file {name}?" params={{ name: file.name }} /> } })) }, [dispatch, t]) }`,
      `${C} const onDelete = useCallback((file) => (e) => { dispatch(showModal({ modalProps: { title: t('k', 'Delete file {name}?', { name: file.name }) } })) }, [dispatch, t]) }`,
    ),
    // 46. Toast from a promise .then
    deferredCase(
      `${C} const submit = () => { void Promise.allSettled(promises).then((results) => { showError(<T keyName="k" defaultValue="An error occurred." />) }) } }`,
      `${C} const submit = () => { void Promise.allSettled(promises).then((results) => { showError(t('k', 'An error occurred.')) }) } }`,
    ),
    // 47. Inline on* JSX handler
    deferredCase(
      `${C} return <button onClick={() => showInfo(<T keyName="k" defaultValue="Saved" />)} /> }`,
      `${C} return <button onClick={() => showInfo(t('k', 'Saved'))} /> }`,
    ),
    // 48. Handler-named local function, no call wrapping the <T>
    deferredCase(
      `${C} const handleSave = () => { const props = { title: <T keyName="k" defaultValue="Saved" /> }; open(props) } }`,
      `${C} const handleSave = () => { const props = { title: t('k', 'Saved') }; open(props) } }`,
    ),
    // 49. on* property in an options object
    deferredCase(
      `${C} return <Form options={{ onSuccess: () => { return <T keyName="k" defaultValue="Done" /> } }} /> }`,
      `${C} return <Form options={{ onSuccess: () => { return t('k', 'Done') } }} /> }`,
    ),
    // 50. Render-prop that hands the <T> to a call instead of returning it
    deferredCase(
      `${C} return <Menu action={() => openModal({ title: <T keyName="k" defaultValue="x" /> })} /> }`,
      `${C} return <Menu action={() => openModal({ title: t('k', 'x') })} /> }`,
    ),
    // 51. Render-prop name, but the <T> is not part of the returned value
    deferredCase(
      `${C} const cols = [{ cell: () => { const modal = { title: <T keyName="k" defaultValue="x" /> }; open(modal); return null } }] }`,
      `${C} const cols = [{ cell: () => { const modal = { title: t('k', 'x') }; open(modal); return null } }] }`,
    ),
    // 52. useEffect callback
    deferredCase(
      `${C} useEffect(() => { setTitle(<T keyName="k" defaultValue="x" />) }, []) }`,
      `${C} useEffect(() => { setTitle(t('k', 'x')) }, []) }`,
    ),
    // 53. setTimeout callback returning the <T>
    deferredCase(
      `${C} setTimeout(() => <T keyName="k" defaultValue="x" />, 100) }`,
      `${C} setTimeout(() => t('k', 'x'), 100) }`,
    ),
    // 54. Initial state at component level: stored once, never re-rendered
    deferredCase(
      `${C} const [title] = useState(<T keyName="k" defaultValue="x" />) }`,
      `${C} const [title] = useState(t('k', 'x')) }`,
    ),
    // 55. Plain local function of unknown role -> in doubt, suggestion
    deferredCase(
      `${C} const confirm = () => <T keyName="k" defaultValue="x" />; return <Button onClick={() => open(confirm())} /> }`,
      `${C} const confirm = () => t('k', 'x'); return <Button onClick={() => open(confirm())} /> }`,
    ),
  ],
})
