<?php
// PHP-API/auth/user_helpers.php

/**
 * Ensures Users.FullName exists so display Name and login Email/Username stay independent.
 */
function ensureUsersFullNameColumn($conn) {
    static $checked = false;
    if ($checked || !$conn) {
        return;
    }
    $sql = "IF COL_LENGTH('Users', 'FullName') IS NULL
            BEGIN
                ALTER TABLE Users ADD FullName NVARCHAR(150) NULL;
            END";
    sqlsrv_query($conn, $sql);
    $checked = true;
}

/**
 * SQL expression returning display name (FullName if non-empty, otherwise Username).
 */
function userDisplayNameSql($alias = '') {
    $prefix = $alias !== '' ? $alias . '.' : '';
    return "COALESCE(NULLIF(LTRIM(RTRIM({$prefix}FullName)), ''), {$prefix}Username)";
}

/**
 * Normalizes a nullable ParentUserId value from SQL Server.
 */
function normalizeParentUserId($value) {
    if ($value === null) {
        return null;
    }
    $str = trim((string)$value);
    if ($str === '' || strtolower($str) === 'null') {
        return null;
    }
    return $str;
}

/**
 * Orders a flat list of user rows into a depth-first hierarchy tree with depth levels.
 * Each item must have 'id', 'name', and 'parentUserId'.
 */
function buildUserHierarchyTree(array $items) {
    $byId = array();
    $childrenMap = array();

    foreach ($items as $item) {
        $id = (string)$item['id'];
        $parentId = normalizeParentUserId($item['parentUserId'] ?? null);
        if ($parentId === $id) {
            $parentId = null;
        }
        $item['id'] = $id;
        $item['parentUserId'] = $parentId;
        $byId[$id] = $item;
    }

    $roots = array();
    foreach ($byId as $id => $item) {
        $parentId = $item['parentUserId'];
        if ($parentId !== null && isset($byId[$parentId])) {
            if (!isset($childrenMap[$parentId])) {
                $childrenMap[$parentId] = array();
            }
            $childrenMap[$parentId][] = $id;
        } else {
            $roots[] = $id;
        }
    }

    $sortByName = function($aId, $bId) use ($byId) {
        return strcasecmp($byId[$aId]['name'] ?? '', $byId[$bId]['name'] ?? '');
    };
    usort($roots, $sortByName);
    foreach ($childrenMap as $pId => &$childIds) {
        usort($childIds, $sortByName);
    }
    unset($childIds);

    $ordered = array();
    $visited = array();

    $walk = function($id, $level) use (&$walk, &$ordered, &$visited, &$byId, &$childrenMap) {
        if (isset($visited[$id]) || !isset($byId[$id])) {
            return;
        }
        $visited[$id] = true;
        $node = $byId[$id];
        $children = $childrenMap[$id] ?? array();
        $node['level'] = $level;
        $node['hasChildren'] = count($children) > 0;
        $node['directChildrenCount'] = count($children);
        $ordered[] = $node;

        foreach ($children as $childId) {
            $walk($childId, $level + 1);
        }
    };

    foreach ($roots as $rootId) {
        $walk($rootId, 0);
    }

    // Fallback for any detached cycle nodes so no user is ever hidden
    foreach ($byId as $id => $item) {
        if (!isset($visited[$id])) {
            $walk($id, 0);
        }
    }

    return $ordered;
}

/**
 * Returns all descendant user IDs (children, grandchildren, etc.) under $rootUserId.
 */
function getUserDescendantIds($conn, $rootUserId) {
    $rootId = trim((string)$rootUserId);
    if ($rootId === '') {
        return array();
    }

    $sql = "SELECT CAST(Id AS NVARCHAR(36)) as Id, CAST(ParentUserId AS NVARCHAR(36)) as ParentUserId FROM Users";
    $stmt = sqlsrv_query($conn, $sql);
    if ($stmt === false) {
        return array();
    }

    $childrenByParent = array();
    while ($row = sqlsrv_fetch_array($stmt, SQLSRV_FETCH_ASSOC)) {
        $id = trim((string)$row['Id']);
        $parentId = normalizeParentUserId($row['ParentUserId']);
        if ($parentId !== null && $parentId !== $id) {
            if (!isset($childrenByParent[$parentId])) {
                $childrenByParent[$parentId] = array();
            }
            $childrenByParent[$parentId][] = $id;
        }
    }

    $descendants = array();
    $visited = array($rootId => true);
    $queue = array($rootId);

    while (!empty($queue)) {
        $current = array_shift($queue);
        if (!isset($childrenByParent[$current])) {
            continue;
        }
        foreach ($childrenByParent[$current] as $childId) {
            if (!isset($visited[$childId])) {
                $visited[$childId] = true;
                $descendants[] = $childId;
                $queue[] = $childId;
            }
        }
    }

    return $descendants;
}
?>
