import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { WorkspaceTabs } from './WorkspaceTabs';

it('shows an attention dot when a workspace has a needs_input pane', () => {
  render(
    <WorkspaceTabs
      workspaces={[{ id: 'w1', name: 'Workspace 1', hasAttention: true, active: true }]}
      onSelect={() => {}}
      onCreate={() => {}}
    />,
  );

  expect(screen.getByLabelText('workspace-attention-w1')).toBeInTheDocument();
});
