import{t as e}from"./preload-helper.DtJlsasS.js";var t=Object.create,n=Object.defineProperty,r=Object.getOwnPropertyDescriptor,i=Object.getOwnPropertyNames,a=Object.getPrototypeOf,o=Object.prototype.hasOwnProperty,s=(e,t)=>()=>(t||(e((t={exports:{}}).exports,t,t.exports),e=null),t.exports),c=(e,t,a,s)=>{if(t&&typeof t==`object`||typeof t==`function`)for(let c of i(t))!o.call(e,c)&&c!==a&&(s=r(t,c),n(e,c,{get:s&&s.get&&!s.configurable?s.get:()=>t[c],enumerable:!s||s.enumerable}));return e},l=((e,r,i)=>(i=e==null?{}:t(a(e)),c(r||!e||!e.__esModule||!o.call(e,`default`)?n(i,`default`,{value:e,enumerable:!0}):i,e)))(s(((e,t)=>{var n=class{constructor(e){e.data===void 0&&(e.data={}),this.data=e.data,this.isMatchIgnored=!1}ignoreMatch(){this.isMatchIgnored=!0}};function r(e){return e.replace(/&/g,`&amp;`).replace(/</g,`&lt;`).replace(/>/g,`&gt;`).replace(/"/g,`&quot;`).replace(/'/g,`&#x27;`)}function i(e,...t){let n=Object.create(null);for(let t in e)n[t]=e[t];return t.forEach(function(e){for(let t in e)n[t]=e[t]}),n}function a(e){if(typeof e!=`object`||!e||Object.isFrozen(e))return e;Object.freeze(e);for(let t of Object.getOwnPropertyNames(e))a(e[t]);return e}var o=`</span>`,s=e=>!!e.scope,c=(e,{prefix:t})=>{if(e.startsWith(`language:`))return e.replace(`language:`,`language-`);if(e.includes(`.`)){let n=e.split(`.`);return[`${t}${n.shift()}`,...n.map((e,t)=>`${e}${`_`.repeat(t+1)}`)].join(` `)}return`${t}${e}`},l=class{constructor(e,t){this.buffer=``,this.classPrefix=t.classPrefix,e.walk(this)}addText(e){this.buffer+=r(e)}openNode(e){if(!s(e))return;let t=c(e.scope,{prefix:this.classPrefix});this.span(t)}closeNode(e){s(e)&&(this.buffer+=o)}value(){return this.buffer}span(e){this.buffer+=`<span class="${e}">`}},u=(e={})=>{let t={children:[]};return Object.assign(t,e),t},d=class e{constructor(){this.rootNode=u(),this.stack=[this.rootNode]}get top(){return this.stack[this.stack.length-1]}get root(){return this.rootNode}add(e){this.top.children.push(e)}openNode(e){let t=u({scope:e});this.add(t),this.stack.push(t)}closeNode(){if(this.stack.length>1)return this.stack.pop()}closeAllNodes(){for(;this.closeNode(););}toJSON(){return JSON.stringify(this.rootNode,null,4)}walk(e){return this.constructor._walk(e,this.rootNode)}static _walk(e,t){return typeof t==`string`?e.addText(t):t.children&&(e.openNode(t),t.children.forEach(t=>this._walk(e,t)),e.closeNode(t)),e}static _collapse(t){typeof t!=`string`&&t.children&&(t.children.every(e=>typeof e==`string`)?t.children=[t.children.join(``)]:t.children.forEach(t=>{e._collapse(t)}))}},ee=class extends d{constructor(e){super(),this.options=e}addText(e){e!==``&&this.add(e)}startScope(e){this.openNode(e)}endScope(){this.closeNode()}__addSublanguage(e,t){let n=e.root;t&&(n.scope=`language:${t}`),this.add(n)}toHTML(){return new l(this,this.options).value()}finalize(){return this.closeAllNodes(),!0}};function f(e){return e?typeof e==`string`?e:e.source:null}function p(e){return g(`(?=`,e,`)`)}function m(e){return g(`(?:`,e,`)*`)}function h(e){return g(`(?:`,e,`)?`)}function g(...e){return e.map(e=>f(e)).join(``)}function _(e){let t=e[e.length-1];return typeof t==`object`&&t.constructor===Object?(e.splice(e.length-1,1),t):{}}function v(...e){return`(`+(_(e).capture?``:`?:`)+e.map(e=>f(e)).join(`|`)+`)`}function y(e){return RegExp(e.toString()+`|`).exec(``).length-1}function te(e,t){let n=e&&e.exec(t);return n&&n.index===0}var b=new RegExp(v(/\[(?:[^\\\]]|\\.)*\]/,/\(\?<(?![=!])[^>]+>/,/\(\?'[^']+'/,/\(\??/,/\\([1-9][0-9]*)/,/\\./));function x(e,{joinWith:t}){let n=0;return e.map(e=>{n+=1;let t=n,r=f(e),i=``;for(;r.length>0;){let e=b.exec(r);if(!e){i+=r;break}i+=r.substring(0,e.index),r=r.substring(e.index+e[0].length),e[0][0]===`\\`&&e[1]?i+=`\\`+String(Number(e[1])+t):(i+=e[0],(e[0]===`(`||/^\(\?[<']/.test(e[0]))&&n++)}return i}).map(e=>`(${e})`).join(t)}var S=/\b\B/,C=`[a-zA-Z]\\w*`,w=`[a-zA-Z_]\\w*`,T=`\\b\\d+(\\.\\d+)?`,E=`(-?)(\\b0[xX][a-fA-F0-9]+|(\\b\\d+(\\.\\d*)?|\\.\\d+)([eE][-+]?\\d+)?)`,D=`\\b(0b[01]+)`,O=`!|!=|!==|%|%=|&|&&|&=|\\*|\\*=|\\+|\\+=|,|-|-=|/=|/|:|;|<<|<<=|<=|<|===|==|=|>>>=|>>=|>=|>>>|>>|>|\\?|\\[|\\{|\\(|\\^|\\^=|\\||\\|=|\\|\\||~`,k=(e={})=>{let t=/^#![ ]*\//;return e.binary&&(e.begin=g(t,/.*\b/,e.binary,/\b.*/)),i({scope:`meta`,begin:t,end:/$/,relevance:0,"on:begin":(e,t)=>{e.index!==0&&t.ignoreMatch()}},e)},A={begin:`\\\\[\\s\\S]`,relevance:0},j={scope:`string`,begin:`'`,end:`'`,illegal:`\\n`,contains:[A]},M={scope:`string`,begin:`"`,end:`"`,illegal:`\\n`,contains:[A]},N={begin:/\b(a|an|the|are|I'm|isn't|don't|doesn't|won't|but|just|should|pretty|simply|enough|gonna|going|wtf|so|such|will|you|your|they|like|more)\b/},P=function(e,t,n={}){let r=i({scope:`comment`,begin:e,end:t,contains:[]},n);r.contains.push({scope:`doctag`,begin:`[ ]*(?=(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):)`,end:/(TODO|FIXME|NOTE|BUG|OPTIMIZE|HACK|XXX):/,excludeBegin:!0,relevance:0});let a=v(`I`,`a`,`is`,`so`,`us`,`to`,`at`,`if`,`in`,`it`,`on`,/[A-Za-z]+['](d|ve|re|ll|t|s|n)/,/[A-Za-z]+[-][a-z]+/,/[A-Za-z][a-z]{2,}/);return r.contains.push({begin:g(/[ ]+/,`(`,a,/[.]?[:]?([.][ ]|[ ])/,`){3}`)}),r},F=P(`//`,`$`),I=P(`/\\*`,`\\*/`),L=P(`#`,`$`),R=Object.freeze({__proto__:null,APOS_STRING_MODE:j,BACKSLASH_ESCAPE:A,BINARY_NUMBER_MODE:{scope:`number`,begin:D,relevance:0},BINARY_NUMBER_RE:D,COMMENT:P,C_BLOCK_COMMENT_MODE:I,C_LINE_COMMENT_MODE:F,C_NUMBER_MODE:{scope:`number`,begin:E,relevance:0},C_NUMBER_RE:E,END_SAME_AS_BEGIN:function(e){return Object.assign(e,{"on:begin":(e,t)=>{t.data._beginMatch=e[1]},"on:end":(e,t)=>{t.data._beginMatch!==e[1]&&t.ignoreMatch()}})},HASH_COMMENT_MODE:L,IDENT_RE:C,MATCH_NOTHING_RE:S,METHOD_GUARD:{begin:`\\.\\s*[a-zA-Z_]\\w*`,relevance:0},NUMBER_MODE:{scope:`number`,begin:T,relevance:0},NUMBER_RE:T,PHRASAL_WORDS_MODE:N,QUOTE_STRING_MODE:M,REGEXP_MODE:{scope:`regexp`,begin:/\/(?=[^/\n]*\/)/,end:/\/[gimuy]*/,contains:[A,{begin:/\[/,end:/\]/,relevance:0,contains:[A]}]},RE_STARTERS_RE:O,SHEBANG:k,TITLE_MODE:{scope:`title`,begin:C,relevance:0},UNDERSCORE_IDENT_RE:w,UNDERSCORE_TITLE_MODE:{scope:`title`,begin:w,relevance:0}});function ne(e,t){e.input[e.index-1]===`.`&&t.ignoreMatch()}function re(e,t){e.className!==void 0&&(e.scope=e.className,delete e.className)}function ie(e,t){t&&e.beginKeywords&&(e.begin=`\\b(`+e.beginKeywords.split(` `).join(`|`)+`)(?!\\.)(?=\\b|\\s)`,e.__beforeBegin=ne,e.keywords=e.keywords||e.beginKeywords,delete e.beginKeywords,e.relevance===void 0&&(e.relevance=0))}function z(e,t){Array.isArray(e.illegal)&&(e.illegal=v(...e.illegal))}function ae(e,t){if(e.match){if(e.begin||e.end)throw Error(`begin & end are not supported with match`);e.begin=e.match,delete e.match}}function oe(e,t){e.relevance===void 0&&(e.relevance=1)}var B=(e,t)=>{if(!e.beforeMatch)return;if(e.starts)throw Error(`beforeMatch cannot be used with starts`);let n=Object.assign({},e);Object.keys(e).forEach(t=>{delete e[t]}),e.keywords=n.keywords,e.begin=g(n.beforeMatch,p(n.begin)),e.starts={relevance:0,contains:[Object.assign(n,{endsParent:!0})]},e.relevance=0,delete n.beforeMatch},V=[`of`,`and`,`for`,`in`,`not`,`or`,`if`,`then`,`parent`,`list`,`value`],H=`keyword`;function U(e,t,n=H){let r=Object.create(null);return typeof e==`string`?i(n,e.split(` `)):Array.isArray(e)?i(n,e):Object.keys(e).forEach(function(n){Object.assign(r,U(e[n],t,n))}),r;function i(e,n){t&&(n=n.map(e=>e.toLowerCase())),n.forEach(function(t){let n=t.split(`|`);r[n[0]]=[e,W(n[0],n[1])]})}}function W(e,t){return t?Number(t):+!G(e)}function G(e){return V.includes(e.toLowerCase())}var se={},K=e=>{console.error(e)},ce=(e,...t)=>{console.log(`WARN: ${e}`,...t)},q=(e,t)=>{se[`${e}/${t}`]||(console.log(`Deprecated as of ${e}. ${t}`),se[`${e}/${t}`]=!0)},J=Error();function le(e,t,{key:n}){let r=0,i=e[n],a={},o={};for(let e=1;e<=t.length;e++)o[e+r]=i[e],a[e+r]=!0,r+=y(t[e-1]);e[n]=o,e[n]._emit=a,e[n]._multi=!0}function ue(e){if(Array.isArray(e.begin)){if(e.skip||e.excludeBegin||e.returnBegin)throw K(`skip, excludeBegin, returnBegin not compatible with beginScope: {}`),J;if(typeof e.beginScope!=`object`||e.beginScope===null)throw K(`beginScope must be object`),J;le(e,e.begin,{key:`beginScope`}),e.begin=x(e.begin,{joinWith:``})}}function de(e){if(Array.isArray(e.end)){if(e.skip||e.excludeEnd||e.returnEnd)throw K(`skip, excludeEnd, returnEnd not compatible with endScope: {}`),J;if(typeof e.endScope!=`object`||e.endScope===null)throw K(`endScope must be object`),J;le(e,e.end,{key:`endScope`}),e.end=x(e.end,{joinWith:``})}}function fe(e){e.scope&&typeof e.scope==`object`&&e.scope!==null&&(e.beginScope=e.scope,delete e.scope)}function Y(e){fe(e),typeof e.beginScope==`string`&&(e.beginScope={_wrap:e.beginScope}),typeof e.endScope==`string`&&(e.endScope={_wrap:e.endScope}),ue(e),de(e)}function pe(e){function t(t,n){return new RegExp(f(t),`m`+(e.case_insensitive?`i`:``)+(e.unicodeRegex?`u`:``)+(n?`g`:``))}class n{constructor(){this.matchIndexes={},this.regexes=[],this.matchAt=1,this.position=0}addRule(e,t){t.position=this.position++,this.matchIndexes[this.matchAt]=t,this.regexes.push([t,e]),this.matchAt+=y(e)+1}compile(){this.regexes.length===0&&(this.exec=()=>null);let e=this.regexes.map(e=>e[1]);this.matcherRe=t(x(e,{joinWith:`|`}),!0),this.lastIndex=0}exec(e){this.matcherRe.lastIndex=this.lastIndex;let t=this.matcherRe.exec(e);if(!t)return null;let n=t.findIndex((e,t)=>t>0&&e!==void 0),r=this.matchIndexes[n];return t.splice(0,n),Object.assign(t,r)}}class r{constructor(){this.rules=[],this.multiRegexes=[],this.count=0,this.lastIndex=0,this.regexIndex=0}getMatcher(e){if(this.multiRegexes[e])return this.multiRegexes[e];let t=new n;return this.rules.slice(e).forEach(([e,n])=>t.addRule(e,n)),t.compile(),this.multiRegexes[e]=t,t}resumingScanAtSamePosition(){return this.regexIndex!==0}considerAll(){this.regexIndex=0}addRule(e,t){this.rules.push([e,t]),t.type===`begin`&&this.count++}exec(e){let t=this.getMatcher(this.regexIndex);t.lastIndex=this.lastIndex;let n=t.exec(e);if(this.resumingScanAtSamePosition()&&!(n&&n.index===this.lastIndex)){let t=this.getMatcher(0);t.lastIndex=this.lastIndex+1,n=t.exec(e)}return n&&(this.regexIndex+=n.position+1,this.regexIndex===this.count&&this.considerAll()),n}}function a(e){let t=new r;return e.contains.forEach(e=>t.addRule(e.begin,{rule:e,type:`begin`})),e.terminatorEnd&&t.addRule(e.terminatorEnd,{type:`end`}),e.illegal&&t.addRule(e.illegal,{type:`illegal`}),t}function o(n,r){let i=n;if(n.isCompiled)return i;[re,ae,Y,B].forEach(e=>e(n,r)),e.compilerExtensions.forEach(e=>e(n,r)),n.__beforeBegin=null,[ie,z,oe].forEach(e=>e(n,r)),n.isCompiled=!0;let s=null;return typeof n.keywords==`object`&&n.keywords.$pattern&&(n.keywords=Object.assign({},n.keywords),s=n.keywords.$pattern,delete n.keywords.$pattern),s||=/\w+/,n.keywords&&=U(n.keywords,e.case_insensitive),i.keywordPatternRe=t(s,!0),r&&(n.begin||=/\B|\b/,i.beginRe=t(i.begin),!n.end&&!n.endsWithParent&&(n.end=/\B|\b/),n.end&&(i.endRe=t(i.end)),i.terminatorEnd=f(i.end)||``,n.endsWithParent&&r.terminatorEnd&&(i.terminatorEnd+=(n.end?`|`:``)+r.terminatorEnd)),n.illegal&&(i.illegalRe=t(n.illegal)),n.contains||=[],n.contains=[].concat(...n.contains.map(function(e){return X(e===`self`?n:e)})),n.contains.forEach(function(e){o(e,i)}),n.starts&&o(n.starts,r),i.matcher=a(i),i}if(e.compilerExtensions||=[],e.contains&&e.contains.includes(`self`))throw Error("ERR: contains `self` is not supported at the top-level of a language.  See documentation.");return e.classNameAliases=i(e.classNameAliases||{}),o(e)}function me(e){return e?e.endsWithParent||me(e.starts):!1}function X(e){return e.variants&&!e.cachedVariants&&(e.cachedVariants=e.variants.map(function(t){return i(e,{variants:null},t)})),e.cachedVariants?e.cachedVariants:me(e)?i(e,{starts:e.starts?i(e.starts):null}):Object.isFrozen(e)?i(e):e}var he=`11.13.0`,ge=class extends Error{constructor(e,t){super(e),this.name=`HTMLInjectionError`,this.html=t}},_e=r,ve=i,Z=Symbol(`nomatch`),ye=7,Q=function(e){let t=Object.create(null),r=Object.create(null),i=[],o=!0,s=`Could not find the language '{}', did you forget to load/include a language module?`,c={disableAutodetect:!0,name:`Plain text`,contains:[]},l={ignoreUnescapedHTML:!1,throwUnescapedHTML:!1,noHighlightRe:/^(no-?highlight)$/i,languageDetectRe:/\blang(?:uage)?-([\w-]+)\b/i,classPrefix:`hljs-`,cssSelector:`pre code`,languages:null,__emitter:ee};function u(e){return l.noHighlightRe.test(e)}function d(e){let t=e.className+` `;t+=e.parentNode?e.parentNode.className:``;let n=l.languageDetectRe.exec(t);if(n){let t=j(n[1]);return t||(ce(s.replace(`{}`,n[1])),ce(`Falling back to no-highlight mode for this block.`,e)),t?n[1]:`no-highlight`}return t.split(/\s+/).find(e=>u(e)||j(e))}function f(e,t,n){let r=``,i=``;typeof t==`object`?(r=e,n=t.ignoreIllegals,i=t.language):(q(`10.7.0`,`highlight(lang, code, ...args) has been deprecated.`),q(`10.7.0`,`Please use highlight(code, options) instead.
https://github.com/highlightjs/highlight.js/issues/2277`),i=e,r=t),n===void 0&&(n=!0);let a={code:r,language:i};L(`before:highlight`,a);let o=a.result?a.result:_(a.language,a.code,n);return o.code=a.code,L(`after:highlight`,o),o}function _(e,r,i,a){let c=Object.create(null);function u(e,t){return e.keywords[t]}function d(){if(!k.keywords){M.addText(N);return}let e=0;k.keywordPatternRe.lastIndex=0;let t=k.keywordPatternRe.exec(N),n=``;for(;t;){n+=N.substring(e,t.index);let r=T.case_insensitive?t[0].toLowerCase():t[0],i=u(k,r);if(i){let[e,a]=i;if(M.addText(n),n=``,c[r]=(c[r]||0)+1,c[r]<=ye&&(P+=a),e.startsWith(`_`))n+=t[0];else{let n=T.classNameAliases[e]||e;p(t[0],n)}}else n+=t[0];e=k.keywordPatternRe.lastIndex,t=k.keywordPatternRe.exec(N)}n+=N.substring(e),M.addText(n)}function ee(){if(N===``)return;let e=null;if(typeof k.subLanguage==`string`){if(!t[k.subLanguage]){M.addText(N);return}e=_(k.subLanguage,N,!0,A[k.subLanguage]),A[k.subLanguage]=e._top}else e=b(N,k.subLanguage.length?k.subLanguage:null);k.relevance>0&&(P+=e.relevance),M.__addSublanguage(e._emitter,e.language)}function f(){k.subLanguage==null?d():ee(),N=``}function p(e,t){e!==``&&(M.startScope(t),M.addText(e),M.endScope())}function m(e,t){let n=1,r=t.length-1;for(;n<=r;){if(!e._emit[n]){n++;continue}let r=T.classNameAliases[e[n]]||e[n],i=t[n];r?p(i,r):(N=i,d(),N=``),n++}}function h(e,t){return e.scope&&typeof e.scope==`string`&&M.openNode(T.classNameAliases[e.scope]||e.scope),e.beginScope&&(e.beginScope._wrap?(p(N,T.classNameAliases[e.beginScope._wrap]||e.beginScope._wrap),N=``):e.beginScope._multi&&(m(e.beginScope,t),N=``)),O.push(e),k=e,k}function g(e,t,r){let i=O[e],a=te(i.endRe,r);if(a){if(i[`on:end`]){let e=new n(i);i[`on:end`](t,e),e.isMatchIgnored&&(a=!1)}if(a){for(;O[e].endsParent&&e>0;)e--;return e}}return i.endsWithParent&&e>0?g(e-1,t,r):null}function v(e){return k.matcher.regexIndex===0?(N+=e[0],1):(L=!0,0)}function y(e){let t=e[0],r=e.rule,i=new n(r),a=[r.__beforeBegin,r[`on:begin`]];for(let n of a)if(n&&(n(e,i),i.isMatchIgnored))return v(t);return r.skip?N+=t:(r.excludeBegin&&(N+=t),f(),!r.returnBegin&&!r.excludeBegin&&(N=t)),h(r,e),r.returnBegin?0:t.length}function x(e){let t=e[0],n=r.substring(e.index),i=g(O.length-1,e,n);if(i===null)return Z;let a=O[i],o=k;for(k.endScope&&k.endScope._wrap?(f(),p(t,k.endScope._wrap)):k.endScope&&k.endScope._multi?(f(),m(k.endScope,e)):o.skip?N+=t:(o.returnEnd||o.excludeEnd||(N+=t),f(),o.excludeEnd&&(N=t));O.length>i;)k.scope&&M.closeNode(),!k.skip&&!k.subLanguage&&(P+=k.relevance),O.pop(),k=O[O.length-1];return a.starts&&h(a.starts,e),o.returnEnd?0:t.length}function S(){for(let e=1;e<O.length;e++){let t=O[e].scope;t&&M.openNode(t)}}let C={};function w(t,n){let a=n&&n[0];if(N+=t,a==null)return f(),0;if(C.type===`begin`&&n.type===`end`&&C.index===n.index&&a===``){if(N+=r.slice(n.index,n.index+1),!o){let t=Error(`0 width match regex (${e})`);throw t.languageName=e,t.badRule=C.rule,t}return 1}if(C=n,n.type===`begin`)return y(n);if(n.type===`illegal`&&!i){let e=Error(`Illegal lexeme "`+a+`" for mode "`+(k.scope||`<unnamed>`)+`"`);throw e.mode=k,e}if(n.type===`end`){let e=x(n);if(e!==Z)return e}if(n.type===`illegal`&&a===``)return n.index===r.length||(N+=`
`),1;if(I>1e5&&I>n.index*3)throw Error(`potential infinite loop, way more iterations than matches`);return N+=a,a.length}let T=j(e);if(!T)throw K(s.replace(`{}`,e)),Error(`Unknown language: "`+e+`"`);let E=pe(T),D=``,O=a?a.slice():[E],k=O[O.length-1],A={},M=new l.__emitter(l);S();let N=``,P=0,F=0,I=0,L=!1;try{if(T.__emitTokens)T.__emitTokens(r,M);else{for(k.matcher.considerAll();;){I++,L?L=!1:k.matcher.considerAll(),k.matcher.lastIndex=F;let e=k.matcher.exec(r);if(!e)break;let t=w(r.substring(F,e.index),e);F=e.index+t}w(r.substring(F))}return M.finalize(),D=M.toHTML(),{language:e,value:D,relevance:P,illegal:!1,_emitter:M,_top:O}}catch(t){if(t.message&&t.message.includes(`Illegal`))return{language:e,value:_e(r),illegal:!0,relevance:0,_illegalBy:{message:t.message,index:F,context:r.slice(F-100,F+100),mode:t.mode,resultSoFar:D},_emitter:M};if(o)return{language:e,value:_e(r),illegal:!1,relevance:0,errorRaised:t,_emitter:M,_top:O};throw t}}function y(e){let t={value:_e(e),illegal:!1,relevance:0,_top:[c],_emitter:new l.__emitter(l)};return t._emitter.addText(e),t}function b(e,n){n=n||l.languages||Object.keys(t);let r=y(e),i=n.filter(j).filter(N).map(t=>_(t,e,!1));i.unshift(r);let[a,o]=i.sort((e,t)=>{if(e.relevance!==t.relevance)return t.relevance-e.relevance;if(e.language&&t.language){if(j(e.language).supersetOf===t.language)return 1;if(j(t.language).supersetOf===e.language)return-1}return 0}),s=a;return s.secondBest=o,s}function x(e,t,n){let i=t&&r[t]||n;e.classList.add(`hljs`),e.classList.add(`language-${i}`)}function S(e){let t=null,n=d(e);if(u(n))return;if(L(`before:highlightElement`,{el:e,language:n}),e.dataset.highlighted){console.log("Element previously highlighted. To highlight again, first unset `dataset.highlighted`.",e);return}if(e.children.length>0&&(l.ignoreUnescapedHTML||(console.warn(`One of your code blocks includes unescaped HTML. This is a potentially serious security risk.`),console.warn(`https://github.com/highlightjs/highlight.js/wiki/security`),console.warn(`The element with unescaped HTML:`),console.warn(e)),l.throwUnescapedHTML))throw new ge(`One of your code blocks includes unescaped HTML.`,e.innerHTML);t=e;let r=t.textContent,i=n?f(r,{language:n,ignoreIllegals:!0}):b(r);e.innerHTML=i.value,e.dataset.highlighted=`yes`,x(e,n,i.language),e.result={language:i.language,re:i.relevance,relevance:i.relevance},i.secondBest&&(e.secondBest={language:i.secondBest.language,relevance:i.secondBest.relevance}),L(`after:highlightElement`,{el:e,result:i,text:r})}function C(e){l=ve(l,e)}let w=()=>{D(),q(`10.6.0`,`initHighlighting() deprecated.  Use highlightAll() now.`)};function T(){D(),q(`10.6.0`,`initHighlightingOnLoad() deprecated.  Use highlightAll() now.`)}let E=!1;function D(e){let t=e&&e.root||document;function n(){D(e)}t===document&&document.readyState===`loading`?(E||window.addEventListener(`DOMContentLoaded`,n,!1),E=!0):t.querySelectorAll(l.cssSelector).forEach(S)}function O(n,r){let i=null;try{i=r(e)}catch(e){if(K(`Language definition for '{}' could not be registered.`.replace(`{}`,n)),o)K(e);else throw e;i=c}i.name||(i.name=n),t[n]=i,i.rawDefinition=r.bind(null,e),i.aliases&&M(i.aliases,{languageName:n})}function k(e){delete t[e];for(let t of Object.keys(r))r[t]===e&&delete r[t]}function A(){return Object.keys(t)}function j(e){return e=(e||``).toLowerCase(),t[e]||t[r[e]]}function M(e,{languageName:t}){typeof e==`string`&&(e=[e]),e.forEach(e=>{r[e.toLowerCase()]=t})}function N(e){let t=j(e);return t&&!t.disableAutodetect}function P(e){e[`before:highlightBlock`]&&!e[`before:highlightElement`]&&(e[`before:highlightElement`]=t=>{e[`before:highlightBlock`](Object.assign({block:t.el},t))}),e[`after:highlightBlock`]&&!e[`after:highlightElement`]&&(e[`after:highlightElement`]=t=>{e[`after:highlightBlock`](Object.assign({block:t.el},t))})}function F(e){P(e),i.push(e)}function I(e){let t=i.indexOf(e);t!==-1&&i.splice(t,1)}function L(e,t){let n=e;i.forEach(function(e){e[n]&&e[n](t)})}function ne(e){return q(`10.7.0`,`highlightBlock will be removed entirely in v12.0`),q(`10.7.0`,`Please use highlightElement now.`),S(e)}Object.assign(e,{highlight:f,highlightAuto:b,highlightAll:D,highlightElement:S,highlightBlock:ne,configure:C,initHighlighting:w,initHighlightingOnLoad:T,registerLanguage:O,unregisterLanguage:k,listLanguages:A,getLanguage:j,registerAliases:M,autoDetection:N,inherit:ve,addPlugin:F,removePlugin:I}),e.debugMode=function(){o=!1},e.safeMode=function(){o=!0},e.versionString=he,e.regex={concat:g,lookahead:p,either:v,optional:h,anyNumberOfTimes:m};for(let e in R)typeof R[e]==`object`&&a(R[e]);return Object.assign(e,R),e},$=Q({});$.newInstance=()=>Q({}),t.exports=$,$.HighlightJS=$,$.default=$}))()).default,u={c:()=>e(()=>import(`./c.9Uu1V0WS.js`),[]),cpp:()=>e(()=>import(`./cpp.DODw6qAs.js`),[]),swift:()=>e(()=>import(`./swift.COFmD5QK.js`),[]),kotlin:()=>e(()=>import(`./kotlin.Dq6skcRW.js`),[]),javascript:()=>e(()=>import(`./javascript.Dmpx7UUy.js`),[]),typescript:()=>e(()=>import(`./typescript.Det4HGaz.js`),[]),python:()=>e(()=>import(`./python.C1IL92T3.js`),[]),csharp:()=>e(()=>import(`./csharp.Bw2uFYFs.js`),[]),dart:()=>e(()=>import(`./dart.CriDc56I.js`),[]),go:()=>e(()=>import(`./go.UQtpkr2G.js`),[]),ruby:()=>e(()=>import(`./ruby.0Wz5BkAL.js`),[]),xml:()=>e(()=>import(`./xml.COl5yFSC.js`),[]),json:()=>e(()=>import(`./json.PmyKWHmm.js`),[]),yaml:()=>e(()=>import(`./yaml.Cd-ZjWvb.js`),[]),cmake:()=>e(()=>import(`./cmake.CgP6gB4W.js`),[]),ini:()=>e(()=>import(`./ini.Bnkq2yR-.js`),[]),markdown:()=>e(()=>import(`./markdown.C2iQbAwc.js`),[])},d=new Map;function ee(e){let t=u[e];if(!t)return Promise.resolve(!1);let n=d.get(e);return n||(n=t().then(t=>(l.registerLanguage(e,t.default),!0),()=>(d.delete(e),!1)),d.set(e,n)),n}var f=`
    code {
      font: inherit;
      color: var(--sl-color-white);
    }
    .hljs-keyword,
    .hljs-doctag,
    .hljs-meta .hljs-keyword,
    .hljs-template-tag,
    .hljs-type,
    .hljs-variable.language_ {
      color: var(--wf-hl-keyword);
    }
    .hljs-title,
    .hljs-title.class_,
    .hljs-title.function_ {
      color: var(--wf-hl-title);
    }
    .hljs-attr,
    .hljs-attribute,
    .hljs-literal,
    .hljs-meta,
    .hljs-number,
    .hljs-operator,
    .hljs-variable,
    .hljs-section {
      color: var(--wf-hl-constant);
    }
    .hljs-string,
    .hljs-regexp,
    .hljs-meta .hljs-string {
      color: var(--wf-hl-string);
    }
    .hljs-built_in,
    .hljs-symbol {
      color: var(--wf-hl-builtin);
    }
    .hljs-comment,
    .hljs-code {
      color: var(--wf-hl-comment);
    }
    .hljs-name,
    .hljs-quote,
    .hljs-selector-tag {
      color: var(--wf-hl-tag);
    }
    .hljs-emphasis {
      font-style: italic;
    }
    .hljs-strong,
    .hljs-section {
      font-weight: 700;
    }
  `;function p(e){let t=e.attachShadow({mode:`open`}),n=document.createElement(`style`);n.textContent=f;let r=document.createElement(`code`);return r.textContent=e.textContent,t.append(n,r),r}var m={calculator:{pkg:`calculator`,format:`yaml`,code:`version: "0.13.0"
doc: Small arithmetic library with typed errors, optional scalars, and typed arrays.

errors:
  - name: CalcError
    doc: Arithmetic failures.
    codes:
      - name: DivisionByZero
        code: 1
        message: division by zero
  - name: ParseError
    doc: Parsing failures with structured payload fields.
    codes:
      - name: NotANumber
        code: 1
        message: "not a number: {text}"
        fields:
          - { name: text, type: string }

functions:
  - name: add
    doc: Add two integers, wrapping on overflow.
    params:
      - { name: a, type: i32 }
      - { name: b, type: i32 }
    return: i32
  - name: divide
    doc: Divide a by b, failing when b is zero.
    params:
      - { name: a, type: i32 }
      - { name: b, type: i32 }
    return: i32
    throws: CalcError
  - name: parse
    doc: Parse an integer from text.
    params:
      - { name: text, type: string }
    return: i32
    throws: ParseError
  - name: mean
    doc: Arithmetic mean of a typed array, or none when empty.
    params:
      - { name: values, type: "[f64]" }
    return: "f64?"
  - name: running_total
    doc: Cumulative sum of integers (typed array in and out).
    params:
      - { name: values, type: "[i32]" }
    return: "[i32]"
`},kvstore:{pkg:`kvstore`,format:`yaml`,code:`version: "0.13.0"
doc: Key-value store exercising objects, callbacks, iterators, and cancellable async.

enums:
  - name: EntryKind
    doc: Storage persistence mode.
    variants:
      - { name: Persistent, value: 0 }
      - { name: Volatile, value: 1 }

records:
  - name: Entry
    doc: A stored key-value entry.
    fields:
      - { name: key, type: string }
      - { name: value, type: bytes }
      - { name: kind, type: EntryKind }
      - { name: expires_at, type: "i64?" }
      - { name: tags, type: "[string]" }

errors:
  - name: KvError
    doc: Errors reported by store operations.
    codes:
      - name: KeyNotFound
        code: 1001
        message: "key not found: {key}"
        fields:
          - { name: key, type: string }
      - name: StoreFull
        code: 1002
        message: "store capacity exceeded"

callbacks:
  - name: Listener
    doc: Observer invoked from producer threads when entries change.
    methods:
      - name: on_put
        doc: Called after a key is stored.
        params:
          - { name: entry, type: Entry }

interfaces:
  - name: Store
    doc: Reference-counted key-value store handle.
    constructors:
      - name: open
        doc: Open a store at path.
        params:
          - { name: path, type: string }
        throws: KvError
    methods:
      - name: put
        doc: Store a value with an optional TTL in seconds.
        params:
          - { name: key, type: string }
          - { name: value, type: bytes }
          - { name: ttl_seconds, type: "i64?" }
        throws: KvError
      - name: get
        doc: Look up an entry by key.
        params:
          - { name: key, type: string }
        return: Entry
        throws: KvError
      - name: keys
        doc: Stream matching keys lazily.
        params:
          - { name: prefix, type: "string?" }
        return: iter<string>
        throws: KvError
      - name: subscribe
        doc: Register a consumer callback listener.
        params:
          - { name: listener, type: Listener }
      - name: compact
        doc: Compact storage asynchronously with cancellation.
        return: u64
        async: true
        cancellable: true
        throws: KvError
`},contacts:{pkg:`contacts`,format:`yaml`,code:`version: "0.13.0"
doc: Records, rich algebraic enums, and nested maps.

enums:
  - name: Kind
    doc: Contact category (C-style enum).
    variants:
      - { name: Personal, value: 0 }
      - { name: Work, value: 10 }
      - { name: Other }
  - name: Change
    doc: Event emitted when the address book changes (rich enum).
    variants:
      - name: Added
        fields:
          - { name: contact, type: Contact }
      - name: Removed
        fields:
          - { name: id, type: u64 }
      - name: Cleared

records:
  - name: Contact
    doc: A single address book entry.
    fields:
      - { name: id, type: u64 }
      - { name: name, type: string }
      - { name: kind, type: Kind }
      - { name: labels, type: "{string:string}" }

functions:
  - name: format_change
    doc: Render a Change event as a summary string.
    params:
      - { name: change, type: Change }
    return: string
`},errorDemo:{pkg:`broken`,format:`yaml`,code:`version: "0.13.0"
doc: Fix the validation errors listed under the editor to generate bindings.

errors:
  - name: DemoError
    codes:
      - name: BadCode
        code: 0
        message: codes must be positive

functions:
  - name: greet
    params:
      - { name: self, type: string }
      - { name: lookup, type: "{f64:string}" }
    return: MissingType
    cancellable: true
`}},h={c:{ext:`.h`},cpp:{ext:`.hpp`},swift:{ext:`.swift`},kotlin:{ext:`.kt`},python:{ext:`.py`},node:{ext:`.d.ts`,path:`index.d.ts`},wasm:{ext:`.d.ts`,path:`index.d.ts`},dotnet:{ext:`.cs`},dart:{ext:`.dart`,path:`lib/src/api.dart`},go:{ext:`.go`,path:`bindings.go`},ruby:{ext:`.rb`}};function g(e){let t=e.toLowerCase();return t.endsWith(`.h`)?`c`:t.endsWith(`.hpp`)||t.endsWith(`.cpp`)?`cpp`:t.endsWith(`.swift`)?`swift`:t.endsWith(`.kt`)||t.endsWith(`.kts`)?`kotlin`:t.endsWith(`.py`)?`python`:t.endsWith(`.cs`)?`csharp`:t.endsWith(`.csproj`)||t.endsWith(`.xml`)?`xml`:t.endsWith(`.go`)?`go`:t.endsWith(`.dart`)?`dart`:t.endsWith(`.rb`)||t.endsWith(`.gemspec`)?`ruby`:t.endsWith(`.ts`)?`typescript`:t.endsWith(`.js`)||t.endsWith(`.mjs`)?`javascript`:t.endsWith(`.json`)?`json`:t.endsWith(`.yaml`)||t.endsWith(`.yml`)?`yaml`:t.endsWith(`.toml`)?`ini`:t.endsWith(`cmakelists.txt`)?`cmake`:t.endsWith(`.md`)?`markdown`:`plaintext`}function _(e,t,n){let r=h[t];if(!r)return 0;let i=e=>e.toLowerCase().replace(/[^a-z0-9]/g,``),a=i(n),o=e=>i(e.slice(e.lastIndexOf(`/`)+1,-r.ext.length)),s=[e=>e===r.path,e=>e.endsWith(r.ext)&&o(e)===a,e=>e.endsWith(r.ext)];for(let t of s){let n=e.findIndex(e=>t(e.path));if(n>=0)return n}return 0}function v(e,t){return`${e} ${t}${e===1?``:`s`}`}function y(e,t,n){let r=document.createElement(e);return r.className=t,n!==void 0&&(r.textContent=n),r}function te(e,t){e.addEventListener(`keydown`,n=>{let r=[...e.querySelectorAll(`[role="tab"]:not([hidden])`)],i=r.indexOf(document.activeElement);if(i<0)return;let a;switch(n.key){case`ArrowRight`:a=(i+1)%r.length;break;case`ArrowLeft`:a=(i-1+r.length)%r.length;break;case`Home`:a=0;break;case`End`:a=r.length-1;break;default:return}n.preventDefault(),t(r[a]),e.querySelector(`[aria-selected="true"]`)?.focus()})}function b(t){let n=t.dataset.assets??``,r=e=>t.querySelector(e),i=r(`#wf-pg-preset`),a=r(`#wf-pg-pkg`),o=r(`#wf-pg-format`),s=r(`#wf-pg-dot`),c=r(`#wf-pg-status-text`),u=r(`#wf-pg-announce`),d=r(`#wf-pg-targets`),f=r(`#wf-pg-output`),h=r(`#wf-pg-editor`),b=r(`#wf-pg-editor-label`),x=r(`#wf-pg-gutter`),S=r(`#wf-pg-diagnostics`),C=r(`#wf-pg-files`),w=r(`#wf-pg-file-meta`),T=r(`#wf-pg-code-panel`),E=p(r(`#wf-pg-code`)),D=r(`#wf-pg-copy`),O=r(`#wf-pg-reset`),k=null,A=``,j=0,M=d.querySelector(`[aria-selected="true"]`)?.dataset.target??`swift`,N=`yaml`,P=[],F=0,I=!1,L=new Set,R,ne,re=0,ie=``,z=!1,ae=i.value,oe=new Map,B=null;function V(e){u.textContent!==e&&(u.textContent=e)}function H(e,t){s.dataset.state=e,c.textContent=t}function U(e){N=e,o.value=e,b.textContent=e===`json`?`api.json`:`api.yml`}function W(){let e=Math.max(1,h.value.split(`
`).length),t=[];for(let n=1;n<=e;n++)t.push(L.has(n)?`<span class="wf-pg-gutter-error">${n}</span>`:`${n}`);x.innerHTML=t.join(`
`),x.scrollTop=h.scrollTop}function G(e,t,n,r,i){h.focus(),h.setSelectionRange(e,t),document.execCommand(`insertText`,!1,n)||(h.setRangeText(n,e,t,`end`),h.dispatchEvent(new Event(`input`,{bubbles:!0}))),h.setSelectionRange(r,i)}function se(e){let{value:t,selectionStart:n,selectionEnd:r}=h;if(!e&&n===r){G(n,r,`  `,n+2,n+2);return}let i=t.lastIndexOf(`
`,n-1)+1,a=r>n&&t[r-1]===`
`?r-1:r,o=t.indexOf(`
`,a),s=o===-1?t.length:o,c=0,l=0,u=t.slice(i,s).split(`
`).map((t,n)=>{let r=e?-(t.match(/^ {1,2}/)?.[0].length??0):2;return n===0&&(c=r),l+=r,e?t.slice(-r):`  ${t}`}).join(`
`);if(l===0)return;let d=Math.max(i,n+c);G(i,s,u,d,Math.max(d,r+l))}function K(e,t){let n=h.value.split(`
`),r=Math.min(Math.max(e,1),n.length)-1,i=0;for(let e=0;e<r;e++)i+=n[e].length+1;let a=Array.from(n[r]).slice(0,Math.max(0,(t??1)-1)).join(``),o=i+a.length;h.focus(),h.setSelectionRange(o,o);let s=parseFloat(getComputedStyle(h).lineHeight)||20;h.scrollTop=Math.max(0,r*s-h.clientHeight/3)}function ce(e){F=e,ue()}function q(){let e=C.contains(document.activeElement);C.replaceChildren(...P.map((e,t)=>{let n=t===F,r=y(`button`,`wf-pg-file-tab${n?` is-active`:``}`,e.path);return r.type=`button`,r.id=`wf-pg-file-${t}`,r.dataset.idx=String(t),r.setAttribute(`role`,`tab`),r.setAttribute(`aria-selected`,String(n)),r.setAttribute(`aria-controls`,`wf-pg-code-panel`),r.tabIndex=n?0:-1,r}));let t=C.querySelector(`.is-active`);if(!t)return;e&&t.focus();let n=t.getBoundingClientRect(),r=C.getBoundingClientRect(),i=n.left-r.left-2;(i<0||n.right>r.right)&&(C.scrollLeft+=i)}function J(e){re++,P=[],F=0,I=!1,C.replaceChildren(),le(),D.disabled=!0,T.removeAttribute(`aria-labelledby`),f.classList.add(`is-message`),E.className=``,E.textContent=e}function le(){let e=P[F];w.classList.toggle(`is-outdated`,I),I?w.textContent=`Out of date`:w.textContent=e?v(e.contents.split(`
`).length,`line`):``}function ue(){let e=++re;F>=P.length&&(F=0);let t=P[F],n=g(t.path);le(),q(),D.disabled=!1,T.setAttribute(`aria-labelledby`,`wf-pg-file-${F}`),f.classList.remove(`is-message`),E.className=``,E.textContent=t.contents,ee(n).then(r=>{if(!r||e!==re)return;let{value:i}=l.highlight(t.contents,{language:n,ignoreIllegals:!0});E.className=`hljs language-${n}`,E.innerHTML=i})}function de(e,t){let n=y(`li`,`wf-pg-diag wf-pg-diag--${t}`),r=y(`div`,`wf-pg-diag-head`);if(r.append(y(`span`,`wf-pg-diag-code`,e.code)),e.line){let t=y(`button`,`wf-pg-diag-loc`,`Line ${e.line}${e.column?`, column ${e.column}`:``}`);t.type=`button`,t.title=`Show in the editor`,t.addEventListener(`click`,()=>K(e.line,e.column)),r.append(t)}else t===`warning`&&r.append(y(`span`,`wf-pg-diag-severity`,`Warning`));return n.append(r,y(`div`,`wf-pg-diag-msg`,e.message)),e.help&&n.append(y(`div`,`wf-pg-diag-help`,`Help: ${e.help}`)),n}function fe(e,t){if(L=new Set(e.flatMap(e=>e.line?[e.line]:[])),W(),e.length===0&&t.length===0){S.hidden=!0,S.replaceChildren();return}let n=y(`ul`,`wf-pg-diag-list`);n.append(...e.map(e=>de(e,`error`)),...t.map(e=>de(e,`warning`))),S.replaceChildren(n),S.hidden=!1}function Y(e=!0){if(window.clearTimeout(R),!k)return;let t=e?P[F]?.path:void 0,n=performance.now(),r;try{r=k.renderIdl(h.value,N,a.value,M)}catch(e){let t=e instanceof Error?e.message:String(e);fe([],[]),J(`The generator failed unexpectedly: ${t}`),H(`error`,`Generator failure`),V(`The generator failed unexpectedly: ${t}`);return}let i=(performance.now()-n).toFixed(1);!r.ok&&/^[\s{]*"?imports"?\s*:/m.test(h.value)&&r.errors.unshift({code:`ImportsNotRead`,message:`The playground can't read imported files, so the types they define are unknown here.`,help:"paste their definitions into this document, or run `weaveffi generate` locally",line:null,column:null}),fe(r.errors,r.warnings);let o=r.warnings.length>0?`, ${v(r.warnings.length,`warning`)}`:``;if(!r.ok){e&&P.length>0?(I=!0,le()):J(`Fix the errors under the editor to generate bindings.`);let t=`${v(r.errors.length,`error`)}${o}`;H(`error`,`${t} · ${i} ms`),V(t);return}I=!1,P=r.files;let s=t?P.findIndex(e=>e.path===t):-1;F=s>=0?s:_(P,M,a.value.trim()||`api`),ue();let c=`${v(r.files.length,`file`)}${o}`;H(`ready`,`Schema ${A} · ABI ${j} · ${c} in ${i} ms`),V(`Generated ${c}`)}function pe(){window.clearTimeout(R),R=window.setTimeout(()=>Y(!0),150)}function me(e){let t=m[e]??m.calculator;X(),ae=e,a.value=t.pkg,U(t.format),B=null,he(t.code),X(),Y(!1)}function X(){oe.set(h.value,{preset:ae,pkg:a.value,format:N})}function he(e){if(!z&&h.value===ie)h.value=e;else{let t=document.activeElement;h.focus({preventScroll:!0}),G(0,h.value.length,e,0,0),t&&t!==document.body?t.focus({preventScroll:!0}):h.blur()}ie=e,h.scrollTop=0,W()}let ge=`wf-playground:${location.pathname}`;function _e(){try{let e={preset:i.value,pkg:a.value,format:N,target:M,source:h.value,edited:z,loadedSource:ie};sessionStorage.setItem(ge,JSON.stringify(e))}catch{}}function ve(){try{let e=JSON.parse(sessionStorage.getItem(ge)??`null`);if(typeof e?.source!=`string`||!m[e.preset])return!1;let t=e=>e.match(/version"?\s*:\s*"([^"]*)"/)?.[1];if(e.edited===!1&&t(e.source)!==t(m[e.preset].code))return!1;ae=i.value=e.preset,a.value=String(e.pkg),U(e.format===`json`?`json`:`yaml`),h.value=e.source,ie=String(e.loadedSource),z=e.edited!==!1,W();let n=d.querySelector(`[data-target="${CSS.escape(String(e.target))}"]`);return n&&Z(n),!0}catch{return!1}}function Z(e){let t=e.dataset.target;t&&t!==M&&(M=t,d.querySelectorAll(`[role="tab"]`).forEach(t=>{let n=t===e;t.classList.toggle(`is-active`,n),t.setAttribute(`aria-selected`,String(n)),t.tabIndex=n?0:-1}),f.setAttribute(`aria-labelledby`,e.id),Y(!1))}function ye(e){let t=new Set(e.map(e=>e.name));d.querySelectorAll(`[role="tab"]`).forEach(e=>{e.hidden=!t.has(e.dataset.target??``)});for(let{name:t,description:n}of e){if(d.querySelector(`[data-target="${CSS.escape(t)}"]`))continue;let e=y(`button`,`wf-pg-target`,t);e.type=`button`,e.id=`wf-pg-tab-${t}`,e.dataset.target=t,e.title=n,e.tabIndex=-1,e.setAttribute(`role`,`tab`),e.setAttribute(`aria-selected`,`false`),e.setAttribute(`aria-controls`,`wf-pg-output`),d.append(e)}let n=d.querySelector(`[data-target="${CSS.escape(M)}"]`);if(!n||n.hidden){let e=d.querySelector(`[role="tab"]:not([hidden])`);e&&Z(e)}}h.addEventListener(`input`,e=>{z=!0;let t=e.inputType?.startsWith(`history`)?oe.get(h.value):void 0;t&&(ae=i.value=t.preset,a.value=t.pkg,U(t.format)),W(),pe()}),h.addEventListener(`scroll`,()=>{x.scrollTop=h.scrollTop});let Q=!1;h.addEventListener(`blur`,()=>{Q=!1}),h.addEventListener(`keydown`,e=>{if(!e.isComposing){if(e.key===`Escape`)Q=!0;else if(e.key===`Tab`&&!e.altKey&&!e.ctrlKey&&!e.metaKey){if(Q){Q=!1;return}e.preventDefault(),se(e.shiftKey)}else if(e.key!==`Shift`&&(Q=!1),e.key===`Enter`&&!e.shiftKey&&!e.altKey&&!e.ctrlKey&&!e.metaKey){let{value:t,selectionStart:n,selectionEnd:r}=h,i=t.lastIndexOf(`
`,n-1)+1,a=t.slice(i,n).match(/^ */)?.[0]??``;if(a){e.preventDefault();let t=n+1+a.length;G(n,r,`\n${a}`,t,t)}}}}),a.addEventListener(`input`,pe),o.addEventListener(`change`,()=>{let e=o.value,t=N;if(e===t)return;let n=h.value,r=null;if(e===`yaml`&&B&&n===B.json)r=B.yaml,B=null;else if(k&&n.trim())try{let i=k.convertIdl(n,t,e);i.ok&&(r=i.source,B=e===`json`?{yaml:n,json:r}:null)}catch{}if(r===null&&e===`json`&&n.trim()&&!/^\s*[{[]/.test(n)){o.value=t;let e=`Fix the errors before converting to JSON`;H(`error`,e),V(e)}else X(),U(e),r!==null&&he(r),X(),Y(!0)}),i.addEventListener(`change`,()=>me(i.value)),O.addEventListener(`click`,()=>me(i.value)),d.addEventListener(`click`,e=>{let t=e.target.closest(`[role="tab"]`);t&&Z(t)}),te(d,Z),C.addEventListener(`click`,e=>{let t=e.target.closest(`[role="tab"]`);t?.dataset.idx&&ce(Number(t.dataset.idx))}),te(C,e=>ce(Number(e.dataset.idx))),D.addEventListener(`click`,async()=>{let e=P[F];if(!e)return;let t;try{await navigator.clipboard.writeText(e.contents),t=`Copied`,V(`Copied ${e.path}`)}catch{t=`Copy failed`,V(`Couldn't copy ${e.path}`)}D.textContent=t,window.clearTimeout(ne),ne=window.setTimeout(()=>{D.textContent=`Copy`},1500)}),ve()||me(i.value),window.addEventListener(`pagehide`,_e),(async()=>{try{if(typeof WebAssembly!=`object`)throw Error(`this browser doesn't support WebAssembly`);if(!n)throw Error(`the bundle was not built`);let t=await e(()=>import(`${n}index.js`),[]);await t.init(`${n}weaveffi_playground.wasm`),k=t,A=k.currentSchemaVersion(),j=k.currentAbiVersion(),o.disabled=!1,ye(k.listTargets()),Y(!1)}catch(e){let t=e instanceof Error?e.message:String(e);H(`error`,`Couldn't load the playground`),V(`Couldn't load the playground: ${t}`),J(`The playground's WebAssembly module failed to load (${t}).\n\nReload the page to try again. If you are building the docs locally, run \`bash scripts/build-playground.sh\` first.`)}})()}var x=document.querySelector(`.wf-playground`);x&&b(x);