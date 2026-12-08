import resolve from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";

export default {
  input: "dist/build/index.js",
  output: {
    format: "cjs",
    file: "main.js",
    exports: "default",
  },
  external: ["obsidian", "child_process", "fs", "os", "path"],
  plugins: [
    resolve({
      browser: true,
    }),
    commonjs(),
  ],
};
