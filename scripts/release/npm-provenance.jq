# The registry attestation locates the staging attempt. Verify it against GitHub and the archive separately.
[
  .attestations[]
  | select(.predicateType == "https://slsa.dev/provenance/v1")
  | .bundle.dsseEnvelope.payload | @base64d | fromjson
  | select(any(.subject[]; .name == ("pkg:npm/%40servrox/code-quality@" + $version)))
  | .predicate
  | .buildDefinition as $build
  | select($build.externalParameters.workflow == {
      repository: ("https://github.com/" + $repo), path: $workflow, ref: "refs/heads/main"
    } and $build.internalParameters.github.event_name == "push")
  | .runDetails.metadata.invocationId
    | capture("^https://github\\.com/servrox/code-quality/actions/runs/(?<run>[0-9]+)/attempts/(?<attempt>[0-9]+)$")
  | . as $invocation
  | $build.resolvedDependencies[]
  | select(.uri == ("git+https://github.com/" + $repo + "@refs/heads/main"))
  | .digest.gitCommit
  | select(test("^[a-f0-9]{40}$"))
  | [., $invocation.run, $invocation.attempt]
] | if length == 1 then .[0] | @tsv else error("Expected one npm provenance locator for this staging workflow") end
