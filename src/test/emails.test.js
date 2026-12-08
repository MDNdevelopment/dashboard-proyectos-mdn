import { isValidEmail, parseEmailList, uniqueEmails } from '../utils/emails'

describe('emails', () => {
  it('valida el formato', () => {
    expect(isValidEmail(' Ana@Cliente.com ')).toBe(true)
    expect(isValidEmail('ana@cliente')).toBe(false)
    expect(isValidEmail('ana cliente.com')).toBe(false)
  })

  it('separa y normaliza listas', () => {
    expect(parseEmailList('A@x.com, b@y.com; c@z.com ')).toEqual(['a@x.com', 'b@y.com', 'c@z.com'])
    expect(uniqueEmails(['a@x.com', 'A@x.com', ''])).toEqual(['a@x.com'])
  })
})
