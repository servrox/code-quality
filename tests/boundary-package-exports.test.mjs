import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import validateBoundaryPackageExports from "../dependency-cruiser/boundary-package-exports.cjs";

const account = { name: "account", path: "packages/account", entrypoints: ["allowed.js"] };
const orders = { name: "orders", path: "packages/orders", entrypoints: ["index.js"] };

/** @param {Record<string, string>} files - Fixture files. @param {typeof account[]} modules - Protected roots. @param {(settings: { baseDir: string; modules: typeof account[] }) => void} check - Assertions. */
const withPackages = (files, modules, check) => {
  const baseDir = realpathSync(mkdtempSync(path.join(tmpdir(), "quality-package-exports-")));

  try {
    for (const boundary of modules) {
      mkdirSync(path.join(baseDir, boundary.path), { recursive: true });
    }
    for (const [name, source] of Object.entries(files)) {
      const target = path.join(baseDir, name);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, source);
    }
    check({ baseDir, modules });
  } finally {
    rmSync(baseDir, { recursive: true, force: true });
  }
};

void test("conditional package exports cannot hide an undeclared require target", () => {
  withPackages(
    {
      "packages/account/package.json": JSON.stringify({
        exports: { import: "./allowed.js", require: "./private.cjs" },
      }),
      "packages/account/allowed.js": "export const value = 1;",
      "packages/account/private.cjs": "module.exports = 2;",
    },
    [account],
    (settings) => {
      assert.throws(() => {
        validateBoundaryPackageExports(settings);
      }, /private\.cjs.*entrypoints/u);
    }
  );
});

void test("nested package discovery stays out of dependencies, Git data and linked directories", () => {
  withPackages(
    {
      "packages/account/package.json": JSON.stringify({ exports: "./allowed.js" }),
      "packages/account/node_modules/dependency/package.json": JSON.stringify({
        exports: "./private.js",
      }),
      "packages/account/.git/package.json": "invalid Git data",
      "outside/package.json": "invalid unprotected package",
    },
    [account],
    (settings) => {
      symlinkSync(
        path.join(settings.baseDir, "outside"),
        path.join(settings.baseDir, account.path, "linked"),
        "junction"
      );
      assert.doesNotThrow(() => {
        validateBoundaryPackageExports(settings);
      });
    }
  );
});

void test("conditional variants must share an owner even when the alternate target is public", () => {
  for (const alternate of ["./unprotected.js", "./packages/orders/index.js"]) {
    withPackages(
      {
        "package.json": JSON.stringify({
          exports: { import: "./packages/account/allowed.js", require: alternate },
        }),
      },
      [account, orders],
      (settings) => {
        assert.throws(() => {
          validateBoundaryPackageExports(settings);
        }, /same module/u);
      }
    );
  }
});

void test("all declared runtime and type export variants are accepted", () => {
  withPackages(
    {
      "packages/account/package.json": JSON.stringify({
        exports: {
          types: "./types.d.ts",
          node: { import: "./allowed.js", require: "./public.cjs" },
          default: null,
        },
      }),
    },
    [{ ...account, entrypoints: ["allowed.js", "public.cjs", "types.d.ts"] }],
    (settings) => {
      assert.doesNotThrow(() => {
        validateBoundaryPackageExports(settings);
      });
    }
  );
});

void test("named package subpaths have independent module owners", () => {
  withPackages(
    {
      "package.json": JSON.stringify({
        exports: {
          "./account": "./packages/account/allowed.js",
          "./orders": "./packages/orders/index.js",
          "./unrelated": ["./other/first.js", "./other/second.js"],
          "./assets/*": "./assets/*.js",
          "./removed": null,
        },
      }),
    },
    [account, orders],
    (settings) => {
      assert.doesNotThrow(() => {
        validateBoundaryPackageExports(settings);
      });
    }
  );
});

void test("fallback arrays validate every non-null target", () => {
  const files = {
    "packages/account/package.json": JSON.stringify({
      exports: [null, "./allowed.js", { default: "./fallback.js" }],
    }),
  };
  withPackages(files, [account], (settings) => {
    assert.throws(() => {
      validateBoundaryPackageExports(settings);
    }, /fallback\.js.*entrypoints/u);
  });
  withPackages(files, [{ ...account, entrypoints: ["allowed.js", "fallback.js"] }], (settings) => {
    assert.doesNotThrow(() => {
      validateBoundaryPackageExports(settings);
    });
  });
});

void test("wildcard targets that may enter protected modules fail closed", () => {
  for (const target of [
    "./packages/account/*.js",
    "./packages/*/allowed.js",
    "./packages/acc*/allowed.js",
  ]) {
    withPackages(
      { "package.json": JSON.stringify({ exports: { "./*": target } }) },
      [account],
      (settings) => {
        assert.throws(() => {
          validateBoundaryPackageExports(settings);
        }, /explicit export targets/u);
      }
    );
  }
});

void test("a wildcard outside the owner cannot be another variant of its public subpath", () => {
  withPackages(
    {
      "package.json": JSON.stringify({
        exports: { import: "./packages/account/allowed.js", default: "./assets/*.js" },
      }),
    },
    [account],
    (settings) => {
      assert.throws(() => {
        validateBoundaryPackageExports(settings);
      }, /same module/u);
    }
  );
});

void test("wildcard prefixes follow directory symlinks before checking module overlap", () => {
  withPackages(
    {
      "package.json": JSON.stringify({
        exports: { import: "./unrelated/*.js", require: "./alias/*.js" },
      }),
    },
    [account],
    (settings) => {
      symlinkSync(
        path.join(settings.baseDir, account.path),
        path.join(settings.baseDir, "alias"),
        "junction"
      );
      assert.throws(() => {
        validateBoundaryPackageExports(settings);
      }, /explicit export targets/u);
    }
  );
});

void test("root string exports are checked and absent legacy targets add no public entrypoint", () => {
  for (const manifest of [
    { exports: "./allowed.js" },
    { exports: { ".": null }, main: "./private.cjs" },
    { name: "account" },
  ]) {
    withPackages(
      { "packages/account/package.json": JSON.stringify(manifest) },
      [account],
      (settings) => {
        assert.doesNotThrow(() => {
          validateBoundaryPackageExports(settings);
        });
      }
    );
  }
});

void test("a null root exports field retains Node's legacy main fallback", () => {
  const files = {
    "packages/account/package.json": JSON.stringify({
      exports: null,
      main: "./private.cjs",
      module: "./allowed.js",
    }),
  };
  withPackages(files, [account], (settings) => {
    assert.throws(() => {
      validateBoundaryPackageExports(settings);
    }, /private\.cjs.*entrypoints/u);
  });
  withPackages(files, [{ ...account, entrypoints: ["allowed.js", "private.cjs"] }], (settings) => {
    assert.doesNotThrow(() => {
      validateBoundaryPackageExports(settings);
    });
  });
});

void test("legacy explicit main, module, types and typings form one root variant group", () => {
  const files = {
    "packages/account/package.json": JSON.stringify({
      main: "public.cjs",
      module: "./allowed.js",
      types: "types.d.ts",
      typings: "./types.d.ts",
    }),
  };
  withPackages(files, [account], (settings) => {
    assert.throws(() => {
      validateBoundaryPackageExports(settings);
    }, /entrypoints/u);
  });
  withPackages(
    files,
    [{ ...account, entrypoints: ["allowed.js", "public.cjs", "types.d.ts"] }],
    (settings) => {
      assert.doesNotThrow(() => {
        validateBoundaryPackageExports(settings);
      });
    }
  );
});

void test("package targets reject absolute paths and traversal instead of normalizing them away", () => {
  for (const target of [
    "../private.js",
    "./dist/../allowed.js",
    "/tmp/private.js",
    "C:\\private.js",
  ]) {
    for (const manifest of [{ exports: target }, { main: target }]) {
      withPackages(
        { "packages/account/package.json": JSON.stringify(manifest) },
        [account],
        (settings) => {
          assert.throws(() => {
            validateBoundaryPackageExports(settings);
          }, /relative.*without.*traversal/u);
        }
      );
    }
  }
});

void test("existing export target symlinks cannot escape their package directory", () => {
  withPackages(
    {
      "packages/account/package.json": JSON.stringify({ exports: "./allowed.js" }),
      "outside.js": "export const value = 1;",
    },
    [account],
    (settings) => {
      symlinkSync(
        path.join(settings.baseDir, "outside.js"),
        path.join(settings.baseDir, "packages/account/allowed.js")
      );
      assert.throws(() => {
        validateBoundaryPackageExports(settings);
      }, /package directory/u);
    }
  );
});

void test("ancestor scanning stops at the canonical analysis root", () => {
  withPackages(
    {
      "package.json": "invalid parent JSON",
      "consumer/packages/account/package.json": '{"exports":"./allowed.js"}',
    },
    [],
    ({ baseDir }) => {
      assert.doesNotThrow(() => {
        validateBoundaryPackageExports({
          baseDir: path.join(baseDir, "consumer"),
          modules: [account],
        });
      });
    }
  );
});
