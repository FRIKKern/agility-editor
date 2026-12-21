# From Barkpark's api/ with its test database configured, run mix test with this file's absolute path.
defmodule Agility.PageQueryTest do
  use BarkparkWeb.ConnCase, async: false

  alias Barkpark.{Auth, Content, Tenancy}

  @dataset "verification"
  @script Path.join(__DIR__, "m4-page-query.mjs")

  @tag :tmp_dir
  test "Barkpark returns a page Agility can read and draw", %{tmp_dir: dir} do
    {input, 0} = System.cmd("node", [@script, "fixture"])
    %{"query" => query, "live" => live, "draft" => draft} = Jason.decode!(input)

    {:ok, ws} = Tenancy.create_workspace(%{slug: "agility", name: "Agility"})
    {:ok, project} = Tenancy.create_project(ws, %{slug: "site", name: "Site"})
    scope = [workspace_id: ws.id, project_id: project.id]
    schema = %{"name" => "page", "title" => "Page", "visibility" => "public", "fields" => []}
    {:ok, _} = Content.upsert_schema(schema, @dataset, scope)

    for page <- [live, %{"_id" => "bare"}] do
      {:ok, _} = Content.create_document("page", page, @dataset, scope)
      {:ok, _} = Content.publish_document(page["_id"], "page", @dataset, scope)
    end

    {:ok, _} = Content.create_document("page", draft, @dataset, scope)

    reader = "agility-#{System.unique_integer([:positive])}"
    {:ok, _} = Auth.create_token(reader, "page reader", @dataset, ["read"], ws.id)
    path = "/w/#{ws.slug}/p/#{project.slug}/v2025-02-19/data/query/#{@dataset}"

    reads = [
      {"published", "home"},
      {"drafts", "home"},
      {"raw", "drafts.home"},
      {"published", "bare"}
    ]

    for {perspective, id} <- reads do
      params = %{"query" => query, "$id" => Jason.encode!(id), "perspective" => perspective}

      conn =
        scoped_conn()
        |> put_req_header("authorization", "Bearer " <> reader)
        |> get(path <> "?" <> URI.encode_query(params, :rfc3986))

      assert %{"query" => ^query, "result" => %{}, "ms" => _} = json_response(conn, 200)
      File.write!(Path.join(dir, perspective <> "-" <> id <> ".json"), conn.resp_body)
    end

    {message, status} = System.cmd("node", [@script, "verify", dir], stderr_to_stdout: true)
    assert status == 0, message
  end
end
