import { describe, expect, test } from 'bun:test'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { SignInNeeded } from '@evmb/workspace'
import { alert } from '../src/identity/IdentityCard'
import { isSignInCopy, readError, signInCopy } from '../src/state'

describe('sign in', () => {
  test('a read stopped for sign-in reads "Sign in to read <chain>."; other refusals as before', () => {
    expect(readError(new SignInNeeded(), 'Household')).toBe('Sign in to read Household.')
    expect(signInCopy('Household')).toBe('Sign in to read Household.')
    expect(readError(new Error('no access to this chain'), 'Household')).toBe('Your key can’t read that chain. Ask its owner to add you.')
    expect(readError(new Error('boom'), 'Household')).toBe('boom')
  })

  test('a stopped read shows a Sign in button; other errors none', () => {
    expect(renderToString(alert(signInCopy('Household')) as ReactElement)).toMatch(/Sign in to read Household\.<button[^>]*>Sign in<\/button>/)
    expect(renderToString(alert('boom') as ReactElement)).not.toContain('button')
    // only copy made by signInCopy (or SignInNeeded's own message) gets the button, not look-alike text
    expect(isSignInCopy(new SignInNeeded().message)).toBe(true)
    expect(isSignInCopy('Sign in to read Elsewhere.')).toBe(false)
  })
})
