/** Jest twin of native/Modules/CoachCalDesignSystem/Tests/CoachCalDesignSystemTests/CoachCalDesignSystemTests.swift — one case, the same behavior sentence. */
import { moduleName } from './index';

describe('CoachCalDesignSystemTests twin', () => {
  it('module name is exposed', () => {
    expect(moduleName).toBe('CoachCalDesignSystem');
  });
});
