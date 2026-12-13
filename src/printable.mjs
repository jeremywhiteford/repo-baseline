const LINE_CONTROLS = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g
const TEXT_CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

const visibleCode = (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`

export const printableLine = (text) => String(text).replace(LINE_CONTROLS, visibleCode)

export const printableText = (text) => String(text).replace(TEXT_CONTROLS, visibleCode)
