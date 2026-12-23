<?php

declare(strict_types=1);

namespace Fixture\Rector;

use PhpParser\Node;
use Rector\Rector\AbstractRector;
use Symplify\RuleDocGenerator\ValueObject\RuleDefinition;
use Testo\Bridge\Rector\Testing\TestRectorFixtures;

#[TestRectorFixtures(__DIR__ . '/Fixture')]
final class NoopRector extends AbstractRector
{
    public function getNodeTypes(): array
    {
        return [Node\Scalar\Int_::class];
    }

    public function refactor(Node $node): ?Node
    {
        return null;
    }

    public function getRuleDefinition(): RuleDefinition
    {
        return new RuleDefinition('Changes nothing.', []);
    }
}
